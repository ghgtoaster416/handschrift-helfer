// Text -> handwritten pages. Places glyph variants on the paper's lines with natural
// variation (size, angle, baseline drift, spacing), plus lists, headings, highlights, tables.
import demoFont from './demo-font.json';
import type { GlyphVariant, PageStroke, PenKind, Profile, RenderedDocument, RenderedPage, RGBA } from './model';
import { geometry, type PageGeometry, type PaperSettings } from './paper';
import { hexToRgba, widthFor } from './pens';
import { makeRng, type Rng } from './rng';
import { documentTitle, parseBlocks, type Block, type Run } from './text/parse';

export interface WritingSettings {
  pen: Exclude<PenKind, 'highlighter'>;
  color: string;
  /** nominal pen width in pt */
  width: number;
  /** letter size multiplier (1 = fits the ruling like normal handwriting) */
  size: number;
  /** 1 = one text line per ruling line / grid row; 2 = every second line */
  lineSpacing: number;
  letterSpacing: number;
  wordSpacing: number;
  /** extra slant in degrees (positive leans right) */
  slant: number;
  /** 0 = very neat, 1 = natural, 2 = sloppy */
  messiness: number;
  seed: number;
  headingStyle: 'underline' | 'plain';
  boldStyle: 'highlight' | 'underline' | 'plain';
  highlightColor: string;
  bullet: '–' | '•';
  removeEmojis: boolean;
}

export const DEFAULT_WRITING: WritingSettings = {
  pen: 'ballpoint',
  color: '#12358c',
  width: 0.85,
  size: 1,
  lineSpacing: 1,
  letterSpacing: 1,
  wordSpacing: 1,
  slant: 0,
  messiness: 1,
  seed: 1,
  headingStyle: 'underline',
  boldStyle: 'highlight',
  highlightColor: '#ffe45c',
  bullet: '–',
  removeEmojis: true,
};

// ---------------------------------------------------------------- glyph source

type DemoGlyph = { adv: number; strokes: number[][] };
const DEMO = demoFont as unknown as Record<string, DemoGlyph>;
const demoCache = new Map<string, GlyphVariant>();

export function demoVariant(ch: string): GlyphVariant | undefined {
  const d = DEMO[ch];
  if (!d || d.strokes.length === 0) return undefined;
  let v = demoCache.get(ch);
  if (!v) {
    const strokes = d.strokes.map((s) => ({
      points: Array.from({ length: s.length / 2 }, (_, i) => ({ x: s[i * 2], y: s[i * 2 + 1], p: 0.5, t: i * 16 })),
    }));
    v = { id: `demo-${ch}`, strokes, ...bounds(strokes), createdAt: 0 };
    demoCache.set(ch, v);
  }
  return v;
}

export function bounds(strokes: { points: { x: number; y: number }[] }[]) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const s of strokes)
    for (const p of s.points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  if (minX === Infinity) return { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  return { minX, maxX, minY, maxY };
}

/** Stand-ins when a character was not written during setup (typographic -> handwritten). */
export const SUBSTITUTES: Record<string, string> = {
  '–': '-', '—': '-', '−': '-', '‐': '-', '‑': '-',
  '„': '"', '“': '"', '”': '"', '«': '"', '»': '"', '‚': "'", '‘': "'", '’': "'", '´': "'", '`': "'",
  '…': '...', '•': '-', '·': '.', '×': 'x', '÷': ':', '≤': '<=', '≥': '>=', '≠': '=/', '→': '->', '⇒': '=>',
  ' ': ' ', ' ': ' ',
};

const COMBINING: Record<string, string> = {
  '\u0301': '´', '\u0300': '`', '\u0302': 'ˆ', '\u0308': '¨', '\u0303': '˜', '\u0327': '¸', '\u030a': '˚', '\u030c': 'ˇ',
};

/** Glyph lookup: own handwriting first, then composed accents, then the demo font. */
class Glyphs {
  missing = new Set<string>();
  private last = new Map<string, number>();
  constructor(
    private profile: Profile | null,
    private rng: Rng,
  ) {}

  has(ch: string) {
    return !!this.profile?.glyphs[ch]?.length;
  }

  /** can this character be written without falling back to the demo font? */
  available(ch: string): boolean {
    if (!this.profile) return !!DEMO[ch]?.strokes.length;
    if (this.has(ch)) return true;
    const nfd = ch.normalize('NFD');
    return nfd.length === 2 && !!COMBINING[nfd[1]] && this.has(nfd[0]) && this.has(COMBINING[nfd[1]]);
  }

  /** one or two glyph pieces (base + accent) */
  get(ch: string): { v: GlyphVariant; dx?: number; dy?: number; accentOf?: GlyphVariant }[] {
    const own = this.profile?.glyphs[ch];
    if (own?.length) return [{ v: this.pickVariant(ch, own) }];
    if (this.profile) {
      const nfd = ch.normalize('NFD');
      if (nfd.length === 2 && COMBINING[nfd[1]] && this.has(nfd[0]) && this.has(COMBINING[nfd[1]])) {
        const base = this.pickVariant(nfd[0], this.profile.glyphs[nfd[0]]);
        const acc = this.pickVariant(COMBINING[nfd[1]], this.profile.glyphs[COMBINING[nfd[1]]]);
        return [{ v: base }, { v: acc, accentOf: base }];
      }
      if (ch.trim()) this.missing.add(ch);
    }
    const d = demoVariant(ch) ?? demoVariant(ch.normalize('NFD')[0]) ?? demoVariant('?');
    return d ? [{ v: d }] : [];
  }

  private pickVariant(ch: string, vs: GlyphVariant[]): GlyphVariant {
    if (vs.length === 1) return vs[0];
    let k = this.rng.int(vs.length);
    if (k === this.last.get(ch)) k = (k + 1 + this.rng.int(vs.length - 1)) % vs.length;
    this.last.set(ch, k);
    return vs[k];
  }
}

// ---------------------------------------------------------------- shaping

interface PlacedGlyph {
  v: GlyphVariant;
  /** x of the ink's left edge relative to the word start, in pt */
  x: number;
  scale: number;
  rot: number;
  dy: number;
  /** extra offset for accents */
  ax: number;
  ay: number;
}

interface Word {
  glyphs: PlacedGlyph[];
  width: number;
  run: Run;
  sizeMul: number;
}

interface Ctx {
  w: WritingSettings;
  g: PageGeometry;
  rng: Rng;
  glyphs: Glyphs;
  /** x-height in pt at size 1 */
  xh: number;
  pages: RenderedPage[];
  page: RenderedPage;
  /** index of the current line on the page */
  line: number;
  ink: RGBA;
  hl: RGBA;
  lineDrift: (x: number) => number;
}

function shapeWord(c: Ctx, text: string, run: Run, sizeMul: number): Word {
  const m = c.w.messiness;
  const scriptMul = run.script ? 0.62 : 1;
  const xh = c.xh * sizeMul * scriptMul;
  const glyphs: PlacedGlyph[] = [];
  let x = 0;
  const chars = [...text].flatMap((ch) => (!c.glyphs.available(ch) && SUBSTITUTES[ch] ? [...SUBSTITUTES[ch]] : [ch]));
  for (const ch of chars) {
    const pieces = c.glyphs.get(ch);
    if (!pieces.length) continue;
    const base = pieces[0].v;
    const scale = 1 + c.rng.gauss(0.035 * m);
    const rot = c.rng.gauss((1.3 * Math.PI) / 180) * m;
    const dy = c.rng.gauss(0.035 * m) * xh + (run.script === 1 ? -0.75 * c.xh * sizeMul : run.script === -1 ? 0.3 * c.xh * sizeMul : 0);
    glyphs.push({ v: base, x, scale, rot, dy, ax: 0, ay: 0 });
    const inkW = (base.maxX - base.minX) * xh * scale;
    for (const p of pieces.slice(1)) {
      // accent: centred over the base glyph, just above its top
      const a = p.v;
      const ax = ((base.maxX - base.minX) - (a.maxX - a.minX)) / 2 * xh * scale;
      const ay = (Math.min(base.minY, -1) - 0.15 - a.maxY) * xh;
      glyphs.push({ v: a, x, scale, rot, dy, ax, ay });
    }
    const gap = (0.16 + c.rng.gauss(0.025 * m)) * xh * c.w.letterSpacing;
    // very thin glyphs (i, l, punctuation) still need a little room
    x += Math.max(inkW, 0.12 * xh) + gap;
  }
  return { glyphs, width: Math.max(0, x - 0.16 * xh * c.w.letterSpacing), run, sizeMul };
}

function spaceWidth(c: Ctx, sizeMul: number): number {
  return (0.62 + c.rng.gauss(0.06 * c.w.messiness)) * c.xh * sizeMul * c.w.wordSpacing;
}

// ---------------------------------------------------------------- drawing

function baselineY(c: Ctx): number {
  return c.g.firstLine + c.line * c.g.pitch;
}

function newPageIfNeeded(c: Ctx, linesNeeded = 1) {
  if (baselineY(c) + (linesNeeded - 1) * c.g.pitch > c.g.lastLine + 0.1) {
    c.page = { strokes: [] };
    c.pages.push(c.page);
    c.line = 0;
  }
  newLineDrift(c);
}

function newLineDrift(c: Ctx) {
  const m = c.w.messiness;
  const slope = c.rng.gauss((0.35 * Math.PI) / 180) * m;
  const amp = 0.06 * c.xh * m;
  const period = 120 + c.rng.next() * 160;
  const phase = c.rng.next() * Math.PI * 2;
  c.lineDrift = (x) => x * Math.tan(slope) + amp * Math.sin((x / period) * Math.PI * 2 + phase);
}

function emitWord(c: Ctx, word: Word, x0: number, baseline: number) {
  const xh = c.xh * word.sizeMul * (word.run.script ? 0.62 : 1);
  const shear = Math.tan((c.w.slant * Math.PI) / 180);
  for (const pg of word.glyphs) {
    const v = pg.v;
    const s = pg.scale * xh;
    const cx = (v.minX + v.maxX) / 2;
    const cos = Math.cos(pg.rot);
    const sin = Math.sin(pg.rot);
    const gx0 = x0 + pg.x + pg.ax;
    const by = baseline + pg.dy + pg.ay + c.lineDrift(gx0);
    for (const st of v.strokes) {
      if (st.points.length === 0) continue;
      const pts = st.points.map((p, i) => {
        // rotate around the glyph's centre at the baseline, then shear for slant
        const lx = (p.x - cx) * s;
        const ly = p.y * s;
        const rx = lx * cos - ly * sin;
        const ry = lx * sin + ly * cos;
        const prev = st.points[Math.max(0, i - 1)];
        const dt = Math.max(1, p.t - prev.t);
        const speed = (Math.hypot(p.x - prev.x, p.y - prev.y) * 100) / dt;
        return {
          x: gx0 + (cx - v.minX) * s + rx - ry * shear,
          y: by + ry,
          w: widthFor(c.w.pen, c.w.width, p.p, speed),
        };
      });
      c.page.strokes.push({ pen: c.w.pen, color: c.ink, width: c.w.width, points: simplify(pts, 0.25) });
    }
  }
}

/** Drop points closer than `min` pt to the previous kept one (keeps files small). */
function simplify<T extends { x: number; y: number }>(pts: T[], min: number): T[] {
  if (pts.length <= 2) return pts;
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const l = out[out.length - 1];
    if (Math.hypot(pts[i].x - l.x, pts[i].y - l.y) >= min) out.push(pts[i]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** A hand-drawn straight line (underline, table rule, bullet). */
function handLine(c: Ctx, x1: number, y1: number, x2: number, y2: number, pen: PenKind = c.w.pen, width = c.w.width, color = c.ink) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  const n = Math.max(2, Math.ceil(len / 12));
  const m = c.w.messiness;
  const wob = c.rng.gauss(0.6 * m);
  const pts = Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const bow = Math.sin(t * Math.PI) * wob + c.rng.gauss(0.12 * m);
    const nx = -(y2 - y1) / (len || 1);
    const ny = (x2 - x1) / (len || 1);
    const pr = 0.45 + 0.15 * Math.sin(t * Math.PI);
    return { x: x1 + (x2 - x1) * t + nx * bow, y: y1 + (y2 - y1) * t + ny * bow, w: widthFor(pen, width, pr, 1) };
  });
  c.page.strokes.push({ pen, color, width, points: pts });
}

// ---------------------------------------------------------------- flowing text

interface FlowOpts {
  x: number;
  /** x where wrapped lines continue (hanging indent) */
  wrapX: number;
  right: number;
  sizeMul: number;
  underlineAll?: boolean;
}

/** Breaks runs into words and writes them line by line. Returns the number of lines used. */
function flow(c: Ctx, runs: Run[], o: FlowOpts): number {
  type Tok = { word: Word } | { space: true; sizeMul: number };
  const toks: Tok[] = [];
  for (const run of runs) {
    const parts = run.text.split(/(\s+)/);
    for (const part of parts) {
      if (!part) continue;
      if (/^\s+$/.test(part)) toks.push({ space: true, sizeMul: o.sizeMul });
      else toks.push({ word: shapeWord(c, part, run, o.sizeMul) });
    }
  }
  let x = o.x;
  let lines = 1;
  let lineItems: { word: Word; x: number }[] = [];
  const flushLine = () => {
    const base = baselineY(c);
    decorate(c, lineItems, base, o);
    for (const it of lineItems) emitWord(c, it.word, it.x, base);
    lineItems = [];
  };
  let pendingSpace = 0;
  for (const t of toks) {
    if ('space' in t) {
      if (lineItems.length) pendingSpace = spaceWidth(c, t.sizeMul);
      continue;
    }
    let word = t.word;
    // words glued without a space (e.g. "x" + superscript "2") must not get a space
    const start = lineItems.length ? x + pendingSpace : x;
    if (start + word.width > o.right && lineItems.length) {
      flushLine();
      c.line++;
      newPageIfNeeded(c);
      lines++;
      x = o.wrapX;
      pendingSpace = 0;
    }
    // a single word longer than the line: split it
    while (word.width > o.right - (lineItems.length ? x + pendingSpace : x) && word.glyphs.length > 1) {
      const avail = o.right - x;
      const cut = word.glyphs.findIndex((g) => g.x + (g.v.maxX - g.v.minX) * c.xh * word.sizeMul > avail);
      const k = Math.max(1, cut);
      const headW = word.glyphs[k].x;
      lineItems.push({ word: { ...word, glyphs: word.glyphs.slice(0, k), width: headW }, x });
      flushLine();
      c.line++;
      newPageIfNeeded(c);
      lines++;
      x = o.wrapX;
      word = { ...word, glyphs: word.glyphs.slice(k).map((g) => ({ ...g, x: g.x - headW })), width: word.width - headW };
    }
    // no space token in between (e.g. "x" followed by a superscript run): glue with a letter gap
    const wx = lineItems.length ? x + (pendingSpace || 0.12 * c.xh * c.w.letterSpacing) : x;
    lineItems.push({ word, x: wx });
    x = wx + word.width;
    pendingSpace = 0;
  }
  flushLine();
  return lines;
}

/** Highlighter, underline and box marks under/around styled words of one line. */
function decorate(c: Ctx, items: { word: Word; x: number }[], base: number, o: FlowOpts) {
  const groups: { kind: 'hl' | 'ul' | 'box'; x1: number; x2: number; size: number }[] = [];
  for (const it of items) {
    const r = it.word.run;
    const kinds: ('hl' | 'ul' | 'box')[] = [];
    if (r.highlight || (r.bold && c.w.boldStyle === 'highlight')) kinds.push('hl');
    if (r.underline || o.underlineAll || (r.bold && c.w.boldStyle === 'underline')) kinds.push('ul');
    if (r.box) kinds.push('box');
    for (const k of kinds) {
      const last = [...groups].reverse().find((g) => g.kind === k);
      if (last && it.x - last.x2 < c.xh * 1.6) last.x2 = it.x + it.word.width;
      else groups.push({ kind: k, x1: it.x, x2: it.x + it.word.width, size: it.word.sizeMul });
    }
  }
  const hlColor = c.hl;
  for (const g of groups) {
    const xh = c.xh * g.size;
    if (g.kind === 'hl') {
      const y = base - 0.55 * xh + c.lineDrift(g.x1);
      handLine(c, g.x1 - 0.2 * xh, y, g.x2 + 0.2 * xh, y + c.rng.gauss(0.08 * xh), 'highlighter', 1.55 * xh, hlColor);
    } else if (g.kind === 'ul') {
      const y = base + 0.28 * xh + c.lineDrift(g.x1);
      handLine(c, g.x1 - 0.1 * xh, y, g.x2 + 0.15 * xh, y + c.rng.gauss(0.06 * xh));
    } else {
      const top = base - 1.75 * xh;
      const bot = base + 0.55 * xh;
      const l = g.x1 - 0.35 * xh;
      const r = g.x2 + 0.35 * xh;
      handLine(c, l, top, r, top);
      handLine(c, r, top, r, bot);
      handLine(c, r, bot, l, bot);
      handLine(c, l, bot, l, top);
    }
  }
}

// ---------------------------------------------------------------- tables

/** Writes a table starting at c.line; leaves c.line on the table's last text line. */
function table(c: Ctx, rows: Run[][][]) {
  const cols = Math.max(...rows.map((r) => r.length));
  const left = c.g.left;
  const pad = 0.6 * c.xh;
  const natural = Array.from({ length: cols }, (_, ci) =>
    Math.max(...rows.map((r) => (r[ci] ?? []).reduce((s, run) => s + shapeWord(c, run.text, run, 1).width + 0.6 * c.xh, 0))) + 2 * pad,
  );
  const total = natural.reduce((a, b) => a + b, 0);
  const avail = c.g.right - left;
  const widths = total <= avail ? natural : natural.map((w) => Math.max(c.xh * 4, (w / total) * avail));
  const xs = [left];
  for (const w of widths) xs.push(xs[xs.length - 1] + w);
  const below = 0.32 * c.g.pitch; // rules sit just under each row's last baseline
  const ruleAbove = (line: number) => c.g.firstLine + (line - 1) * c.g.pitch + below;

  let hl: number[] = [ruleAbove(c.line)];
  const drawBorders = () => {
    for (const y of hl) handLine(c, left, y, xs[xs.length - 1], y);
    for (const x of xs) handLine(c, x, hl[0], x, hl[hl.length - 1]);
  };

  rows.forEach((row, ri) => {
    // write the row's cells into a scratch page without page breaks, then place it
    const page = c.page;
    const g = c.g;
    c.g = { ...g, lastLine: Infinity };
    const start = c.line;
    let lines = 1;
    const strokes: PageStroke[] = [];
    row.forEach((cell, ci) => {
      c.page = { strokes: [] };
      c.line = start;
      const runs = ri === 0 ? cell.map((r) => ({ ...r, bold: false, underline: false })) : cell;
      lines = Math.max(lines, flow(c, runs, { x: xs[ci] + pad, wrapX: xs[ci] + pad, right: xs[ci + 1] - pad, sizeMul: 1 }));
      strokes.push(...c.page.strokes);
    });
    c.g = g;
    c.page = page;
    c.line = start;
    if (baselineY(c) + (lines - 1) * g.pitch > g.lastLine && start > 0) {
      // row does not fit: close this page's table part and continue on a new page
      drawBorders();
      c.page = { strokes: [] };
      c.pages.push(c.page);
      c.line = 1;
      const dy = (c.line - start) * g.pitch;
      for (const s of strokes) s.points = s.points.map((p) => ({ ...p, y: p.y + dy }));
      hl = [ruleAbove(c.line)];
    }
    c.page.strokes.push(...strokes);
    c.line += lines - 1;
    hl.push(ruleAbove(c.line + 1));
    c.line++;
  });
  c.line--;
  drawBorders();
}

// ---------------------------------------------------------------- blocks

export function layoutBlocks(blocks: Block[], profile: Profile | null, paper: PaperSettings, w: WritingSettings): RenderedDocument {
  const g = geometry(paper, w.lineSpacing);
  const rng = makeRng(w.seed);
  const first: RenderedPage = { strokes: [] };
  const c: Ctx = {
    w,
    g,
    rng,
    glyphs: new Glyphs(profile, rng),
    xh: g.cell ? 5 * (72 / 25.4) * 0.42 * w.size : g.pitch / w.lineSpacing * 0.36 * w.size,
    pages: [first],
    page: first,
    line: 0,
    ink: hexToRgba(w.color),
    hl: hexToRgba(w.highlightColor, 1),
    lineDrift: () => 0,
  };
  newLineDrift(c);
  const indentStep = 1.9 * c.xh * 1.6;
  let prev: Block['type'] | null = null;

  // c.line always points at the next free line; every block writes from there
  for (const b of blocks) {
    if (b.type === 'blank') {
      if (c.line > 0) c.line++; // one empty line, but never at the top of a page
      prev = 'blank';
      continue;
    }
    if ((b.type === 'heading' || b.type === 'table') && c.line > 0 && prev && prev !== 'blank') c.line++;
    newPageIfNeeded(c, b.type === 'table' ? 2 : 1);
    if (b.type === 'table' && c.line === 0) c.line = 1; // room for the top rule
    switch (b.type) {
      case 'heading': {
        const sizeMul = b.level === 1 ? 1.35 : b.level === 2 ? 1.2 : 1.1;
        flow(c, b.runs.map((r) => ({ ...r, bold: false })), {
          x: g.left,
          wrapX: g.left,
          right: g.right,
          sizeMul,
          underlineAll: w.headingStyle === 'underline',
        });
        break;
      }
      case 'paragraph':
        flow(c, b.runs, { x: g.left, wrapX: g.left, right: g.right, sizeMul: 1 });
        break;
      case 'item': {
        const x = g.left + b.level * indentStep;
        const marker = b.ordered ? b.marker : w.bullet === '•' ? '•' : '-';
        const mw = shapeWord(c, marker, { text: marker }, 1);
        const textX = x + Math.max(mw.width + 0.7 * c.xh, b.ordered ? 1.6 * c.xh : 1.2 * c.xh);
        emitWord(c, mw, x, baselineY(c));
        flow(c, b.runs, { x: textX, wrapX: textX, right: g.right, sizeMul: 1 });
        break;
      }
      case 'math':
        flow(c, b.runs, { x: g.left + indentStep, wrapX: g.left + indentStep, right: g.right, sizeMul: 1 });
        break;
      case 'code':
        b.lines.forEach((l, i) => {
          if (i) {
            c.line++;
            newPageIfNeeded(c);
          }
          const ind = (l.length - l.trimStart().length) * 0.5 * c.xh;
          flow(c, [{ text: l.trim() }], { x: g.left + ind, wrapX: g.left + ind + indentStep, right: g.right, sizeMul: 1 });
        });
        break;
      case 'rule': {
        const y = baselineY(c) - 0.4 * c.g.pitch;
        handLine(c, g.left, y, g.right, y);
        break;
      }
      case 'table':
        table(c, b.rows);
        break;
    }
    c.line++;
    prev = b.type;
  }
  const pages = c.pages.filter((p, i) => i === 0 || p.strokes.length > 0);
  return { title: documentTitle(blocks), pages, missing: [...c.glyphs.missing] };
}

export function layoutText(text: string, profile: Profile | null, paper: PaperSettings, w: WritingSettings): RenderedDocument {
  return layoutBlocks(parseBlocks(text, { removeEmojis: w.removeEmojis }), profile, paper, w);
}
