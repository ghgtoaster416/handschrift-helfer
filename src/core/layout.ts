// Text -> handwritten pages. Places glyph variants on the paper's lines with natural
// variation (size, angle, baseline drift, spacing), plus lists, headings, highlights,
// tables, mind maps and formulas (2D maths layout from ./math).
import { Glyphs, SUBSTITUTES, type GlyphInfo } from './glyphs/glyphs';
import { AXIS, layoutMath, layoutMathChunks, type MathFont, type MBox } from './math/mathlayout';
import { layoutMindmap, type MindmapPen } from './mindmap';
import type { PageStroke, PenKind, Profile, RenderedDocument, RenderedPage, RGBA } from './model';
import { geometry, type PageGeometry, type PaperSettings } from './paper';
import { hexToRgba, widthFor } from './pens';
import { makeRng, type Rng } from './rng';
import { documentTitle, parseBlocks, type Block, type CellAlign, type Run } from './text/parse';

export { bounds, demoVariant } from './glyphs/glyphs';

/** where the letters sit: centred between two lines, on the line, or exactly as written */
export type LetterAlign = 'center' | 'line' | 'raw';
/** Gitter, nur Innenlinien, T-Tabelle (Kopflinie + Spalten), ohne Linien */
export type TableStyle = 'grid' | 'inner' | 'header' | 'none';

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
  align: LetterAlign;
  tableStyle: TableStyle;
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
  align: 'center',
  tableStyle: 'grid',
};

// Unicode super-/subscripts in plain text (H₂O, x², 10⁻³) are written small and raised/lowered.
const SUPERSCRIPTS: Record<string, string> = {
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
  '⁺': '+', '⁻': '-', '⁼': '=', '⁽': '(', '⁾': ')', 'ⁿ': 'n', 'ⁱ': 'i', 'ˣ': 'x',
};
const SUBSCRIPTS: Record<string, string> = {
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
  '₊': '+', '₋': '-', '₌': '=', '₍': '(', '₎': ')', 'ₐ': 'a', 'ₑ': 'e', 'ₒ': 'o', 'ₓ': 'x', 'ᵢ': 'i',
  'ⱼ': 'j', 'ₙ': 'n', 'ₘ': 'm', 'ₖ': 'k', 'ₜ': 't', 'ₚ': 'p', 'ₛ': 's',
};
const VULGAR: Record<string, string> = { '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4', '⅕': '1/5', '⅛': '1/8' };

// ---------------------------------------------------------------- shaping

interface PlacedGlyph {
  info: GlyphInfo;
  /** x of the ink's left edge relative to the word start, in pt */
  x: number;
  /** pt per glyph unit */
  s: number;
  rot: number;
  /** vertical offset of the glyph's baseline in pt */
  dy: number;
}

interface PlacedMath {
  box: MBox;
  x: number;
  /** pt per maths unit (x-height) */
  mxh: number;
}

/** a stretch of a word with one style (for highlighter and underline marks) */
interface Seg {
  x1: number;
  x2: number;
  run: Run;
  sizeMul: number;
}

/** an unbreakable piece of a line: letters and/or formula pieces */
export interface Word {
  glyphs: PlacedGlyph[];
  maths: PlacedMath[];
  width: number;
  /** ink above / below the baseline in pt */
  asc: number;
  desc: number;
  segs: Seg[];
}

export interface Ctx {
  w: WritingSettings;
  g: PageGeometry;
  rng: Rng;
  glyphs: Glyphs;
  font: MathFont;
  /** x-height in pt at size 1 */
  xh: number;
  /** distance of two ruling lines (a text line spans several with wider line spacing) */
  rowH: number;
  /** first line used on a page */
  startLine: number;
  /** typical capital height and descender depth of this handwriting, in x-heights */
  capH: number;
  descH: number;
  pages: RenderedPage[];
  page: RenderedPage;
  /** index of the current line on the page */
  line: number;
  ink: RGBA;
  hl: RGBA;
  lineDrift: (x: number) => number;
}

export function shapeWord(c: Ctx, text: string, run: Run, sizeMul: number): Word {
  const m = c.w.messiness;
  const glyphs: PlacedGlyph[] = [];
  let x = 0;
  let asc = 0;
  let desc = 0;
  let lastGap = 0;
  const base = c.xh * sizeMul;
  const chars = [...text].flatMap((ch) =>
    c.glyphs.has(ch) ? [ch] : VULGAR[ch] ? [...VULGAR[ch]] : !c.glyphs.available(ch) && SUBSTITUTES[ch] ? [...SUBSTITUTES[ch]] : [ch],
  );
  for (const raw of chars) {
    const own = c.glyphs.has(raw);
    const script = !own && SUPERSCRIPTS[raw] ? 1 : !own && SUBSCRIPTS[raw] ? -1 : run.script;
    const ch = own ? raw : SUPERSCRIPTS[raw] ?? SUBSCRIPTS[raw] ?? raw;
    const xh = base * (script ? 0.62 : 1);
    const info = c.glyphs.get(ch);
    if (!info) {
      x += 0.4 * xh;
      continue;
    }
    const s = xh * (1 + c.rng.gauss(0.035 * m));
    const rot = c.rng.gauss((1.3 * Math.PI) / 180) * m;
    const dy = info.dy * s + c.rng.gauss(0.035 * m) * xh + (script === 1 ? -0.75 * base : script === -1 ? 0.3 * base : 0);
    glyphs.push({ info, x, s, rot, dy });
    asc = Math.max(asc, -(info.minY * s + dy));
    desc = Math.max(desc, info.maxY * s + dy);
    lastGap = (0.16 + c.rng.gauss(0.025 * m)) * xh * c.w.letterSpacing;
    // very thin glyphs (i, l, punctuation) still need a little room
    x += Math.max(info.w * s, 0.12 * xh) + lastGap;
  }
  const width = Math.max(0, x - lastGap);
  return { glyphs, maths: [], width, asc, desc, segs: [{ x1: 0, x2: width, run, sizeMul }] };
}

function mathWord(box: MBox, mxh: number, run: Run, sizeMul: number): Word {
  const width = box.w * mxh;
  return { glyphs: [], maths: [{ box, x: 0, mxh }], width, asc: box.asc * mxh, desc: box.desc * mxh, segs: [{ x1: 0, x2: width, run, sizeMul }] };
}

function joinWords(a: Word, b: Word, gap: number): Word {
  const dx = a.width + gap;
  return {
    glyphs: [...a.glyphs, ...b.glyphs.map((g) => ({ ...g, x: g.x + dx }))],
    maths: [...a.maths, ...b.maths.map((mm) => ({ ...mm, x: mm.x + dx }))],
    width: dx + b.width,
    asc: Math.max(a.asc, b.asc),
    desc: Math.max(a.desc, b.desc),
    segs: [...a.segs, ...b.segs.map((s) => ({ ...s, x1: s.x1 + dx, x2: s.x2 + dx }))],
  };
}

/** the part of a text word between from and to (pt), moved to start at 0 */
function sliceWord(w: Word, from: number, to: number): Word {
  const glyphs = w.glyphs.filter((g) => g.x >= from - 0.01 && g.x < to - 0.01).map((g) => ({ ...g, x: g.x - from }));
  const width = Math.min(to, w.width) - from;
  const segs = w.segs
    .filter((s) => s.x2 > from && s.x1 < to)
    .map((s) => ({ ...s, x1: Math.max(0, s.x1 - from), x2: Math.min(width, s.x2 - from) }));
  return { ...w, glyphs, maths: [], width, segs };
}

export function spaceWidth(c: Ctx, sizeMul: number): number {
  return (0.62 + c.rng.gauss(0.06 * c.w.messiness)) * c.xh * sizeMul * c.w.wordSpacing;
}

interface Tok {
  word: Word;
  /** space before this word when it is not at the start of a line */
  gap: number;
  /** a forced line break (<br> in a table cell) comes before this word */
  br?: boolean;
}

/** widest line of a cell's words (lines end at forced breaks) */
export function naturalWidth(toks: Tok[]): number {
  let best = 0;
  let cur = 0;
  toks.forEach((t, i) => {
    if (t.br) cur = 0;
    cur += t.word.width + (i && !t.br ? t.gap : 0);
    best = Math.max(best, cur);
  });
  return best;
}

/** Runs -> words; text glued to a formula ("$x$-Achse") stays one unbreakable word. */
export function tokens(c: Ctx, runs: Run[], sizeMul: number): Tok[] {
  const out: Tok[] = [];
  let space = true;
  let br = false;
  const add = (word: Word, forcedGap?: number) => {
    const last = out[out.length - 1];
    if (last && !space && !br && forcedGap === undefined) last.word = joinWords(last.word, word, 0.12 * c.xh * sizeMul * c.w.letterSpacing);
    else out.push({ word, gap: forcedGap ?? spaceWidth(c, sizeMul), br: br || undefined });
    space = false;
    br = false;
  };
  for (const run of runs) {
    if (run.math) {
      const mxh = c.xh * sizeMul;
      const chunks = layoutMathChunks(run.math.tex, { display: !!run.math.display, font: c.font });
      chunks.forEach((ch, i) => add(mathWord(ch.box, mxh, run, sizeMul), i ? ch.gap * mxh : undefined));
      continue;
    }
    for (const part of run.text.split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) {
        space = true;
        if (part.includes('\n') && out.length) br = true;
      } else add(shapeWord(c, part, run, sizeMul));
    }
  }
  return out;
}

// ---------------------------------------------------------------- lines

export const lineY = (c: Ctx, n = c.line) => c.g.firstLine + n * c.g.pitch;

/** baseline for text on line n: on the paper line, or raised so the letters sit in the middle of the row */
export function textBaseline(c: Ctx, sizeMul = 1, n = c.line): number {
  const y = lineY(c, n);
  if (c.w.align !== 'center') return y;
  const xh = c.xh * sizeMul;
  return y - Math.max(0, c.rowH / 2 - ((c.capH - c.descH) / 2) * xh);
}

/** highest point text of line n may reach without touching the line above */
function textTop(c: Ctx, n: number): number {
  return c.w.align === 'center' ? lineY(c, n - 1) : lineY(c, n) - c.capH * c.xh;
}

export function newPage(c: Ctx) {
  c.page = { strokes: [] };
  c.pages.push(c.page);
  c.line = c.startLine;
}

export function newPageIfNeeded(c: Ctx, linesNeeded = 1) {
  if (lineY(c) + (linesNeeded - 1) * c.g.pitch > c.g.lastLine + 0.1) newPage(c);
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

// ---------------------------------------------------------------- drawing

function emitGlyph(c: Ctx, info: GlyphInfo, xLeft: number, baseY: number, s: number, rot: number) {
  const shear = Math.tan((c.w.slant * Math.PI) / 180);
  const cx = info.w / 2;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  for (const piece of info.pieces) {
    const v = piece.v;
    for (const st of v.strokes) {
      if (st.points.length === 0) continue;
      const pts = st.points.map((p, i) => {
        // rotate around the glyph's centre at the baseline, then shear for slant
        const lx = (p.x - v.minX + piece.ax - cx) * s;
        const ly = (p.y + piece.ay) * s;
        const rx = lx * cos - ly * sin;
        const ry = lx * sin + ly * cos;
        const prev = st.points[Math.max(0, i - 1)];
        const dt = Math.max(1, p.t - prev.t);
        const speed = (Math.hypot(p.x - prev.x, p.y - prev.y) * 100) / dt;
        return { x: xLeft + cx * s + rx - ry * shear, y: baseY + ry, w: widthFor(c.w.pen, c.w.width, p.p, speed) };
      });
      c.page.strokes.push({ pen: c.w.pen, color: c.ink, width: c.w.width, points: simplify(pts, 0.25) });
    }
  }
}

export function emitWord(c: Ctx, word: Word, x0: number, baseline: number) {
  for (const pg of word.glyphs) {
    const gx = x0 + pg.x;
    emitGlyph(c, pg.info, gx, baseline + pg.dy + c.lineDrift(gx), pg.s, pg.rot);
  }
  for (const mm of word.maths) emitMath(c, mm.box, x0 + mm.x, baseline, mm.mxh);
}

/** A laid-out formula: glyphs with a little natural variation, lines drawn with the pen. */
function emitMath(c: Ctx, box: MBox, x0: number, base: number, mxh: number) {
  const m = c.w.messiness;
  const shear = Math.tan((c.w.slant * Math.PI) / 180);
  for (const it of box.items) {
    if (it.k === 'g') {
      const gx = x0 + it.x * mxh - it.y * mxh * shear;
      const s = it.s * mxh * (1 + c.rng.gauss(0.03 * m));
      const by = base + it.y * mxh + c.rng.gauss(0.03 * m) * it.s * mxh + c.lineDrift(gx);
      emitGlyph(c, it.g, gx, by, s, c.rng.gauss((1.1 * Math.PI) / 180) * m);
    } else {
      handPath(
        c,
        it.pts.map((p) => {
          const x = x0 + p.x * mxh - p.y * mxh * shear;
          return { x, y: base + p.y * mxh + c.lineDrift(x) };
        }),
      );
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
export function handLine(c: Ctx, x1: number, y1: number, x2: number, y2: number, pen: PenKind = c.w.pen, width = c.w.width, color = c.ink) {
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

/** A hand-drawn polyline/curve (fraction bar, root sign, brace, mind-map branch). */
export function handPath(c: Ctx, pts: { x: number; y: number }[], pen: PenKind = c.w.pen, width = c.w.width, color = c.ink) {
  if (pts.length < 2) return;
  const m = c.w.messiness;
  const dense: { x: number; y: number }[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 4));
    for (let k = 1; k <= n; k++) dense.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  const amp = 0.22 * m;
  const period = 30 + c.rng.next() * 50;
  const phase = c.rng.next() * Math.PI * 2;
  let len = 0;
  const out = dense.map((p, i) => {
    if (i) len += Math.hypot(p.x - dense[i - 1].x, p.y - dense[i - 1].y);
    const a = dense[Math.max(0, i - 1)];
    const b = dense[Math.min(dense.length - 1, i + 1)];
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const off = amp * Math.sin((len / period) * Math.PI * 2 + phase);
    const t = i / (dense.length - 1);
    return { x: p.x - ((b.y - a.y) / d) * off, y: p.y + ((b.x - a.x) / d) * off, w: widthFor(pen, width, 0.45 + 0.15 * Math.sin(t * Math.PI), 1) };
  });
  c.page.strokes.push({ pen, color, width, points: simplify(out, 0.25) });
}

// ---------------------------------------------------------------- flowing text

export interface FlowOpts {
  x: number;
  /** x where wrapped lines continue (hanging indent) */
  wrapX: number;
  right: number;
  sizeMul: number;
  underlineAll?: boolean;
  align?: CellAlign;
  /** called with the baseline of the first written line (for list markers) */
  onFirstLine?: (baseline: number) => void;
}

const over = (c: Ctx, amount: number) => (amount > 0 ? Math.ceil(amount / c.g.pitch) : 0);

/** Breaks runs into words and writes them line by line. Returns the number of lines used. */
export function flow(c: Ctx, runs: Run[], o: FlowOpts): number {
  const toks = tokens(c, runs, o.sizeMul);
  let x = o.x;
  let lines = 1;
  let first = true;
  let items: { word: Word; x: number }[] = [];
  /** writes the collected line; returns how many extra lines its deep parts need below */
  const flush = (): number => {
    if (!items.length) return 0;
    const asc = Math.max(...items.map((i) => i.word.asc));
    const desc = Math.max(...items.map((i) => i.word.desc));
    // tall formulas (fractions …) get room above, if there is a line above
    const up = c.line > c.startLine ? over(c, asc - (c.g.pitch - 0.3 * c.xh)) : 0;
    if (up) {
      c.line += up;
      lines += up;
      newPageIfNeeded(c);
    }
    const base = textBaseline(c, o.sizeMul);
    if (o.align && o.align !== 'l') {
      const last = items[items.length - 1];
      const free = o.right - (last.x + last.word.width);
      const shift = o.align === 'c' ? free / 2 : free;
      if (shift > 0) for (const it of items) it.x += shift;
    }
    if (first) o.onFirstLine?.(base);
    first = false;
    decorate(c, items, base, o);
    for (const it of items) emitWord(c, it.word, it.x, base);
    items = [];
    return over(c, desc - (c.g.pitch - 1.1 * c.xh));
  };
  const breakLine = () => {
    const down = flush();
    c.line += 1 + down;
    lines += 1 + down;
    newPageIfNeeded(c);
    x = o.wrapX;
  };
  for (const t of toks) {
    let word = t.word;
    if (t.br || (items.length && x + t.gap + word.width > o.right)) breakLine();
    // a single text word longer than the line: split it
    while (!word.maths.length && word.glyphs.length > 1 && x + (items.length ? t.gap : 0) + word.width > o.right) {
      if (items.length) {
        breakLine();
        continue;
      }
      const avail = o.right - x;
      const k = Math.max(1, word.glyphs.findIndex((g) => g.x + g.info.w * g.s > avail));
      if (k >= word.glyphs.length) break;
      const cut = word.glyphs[k].x;
      items.push({ word: sliceWord(word, 0, cut), x });
      breakLine();
      word = sliceWord(word, cut, Infinity);
      word.width = Math.max(0, word.width);
    }
    const wx = items.length ? x + t.gap : x;
    items.push({ word, x: wx });
    x = wx + word.width;
  }
  const down = flush();
  if (first) o.onFirstLine?.(textBaseline(c, o.sizeMul));
  c.line += down;
  lines += down;
  return lines;
}

/** Highlighter, underline and box marks under/around styled words of one line. */
function decorate(c: Ctx, items: { word: Word; x: number }[], base: number, o: FlowOpts) {
  type Group = { kind: 'hl' | 'ul' | 'box'; x1: number; x2: number; size: number; asc: number; desc: number };
  const groups: Group[] = [];
  for (const it of items) {
    for (const sg of it.word.segs) {
      const r = sg.run;
      const kinds: Group['kind'][] = [];
      if (r.highlight || (r.bold && c.w.boldStyle === 'highlight')) kinds.push('hl');
      if (r.underline || o.underlineAll || (r.bold && c.w.boldStyle === 'underline')) kinds.push('ul');
      if (r.box) kinds.push('box');
      const x1 = it.x + sg.x1;
      const x2 = it.x + sg.x2;
      for (const k of kinds) {
        const last = [...groups].reverse().find((g) => g.kind === k);
        if (last && x1 - last.x2 < c.xh * 1.6) {
          last.x2 = Math.max(last.x2, x2);
          last.asc = Math.max(last.asc, it.word.asc);
          last.desc = Math.max(last.desc, it.word.desc);
        } else groups.push({ kind: k, x1, x2, size: sg.sizeMul, asc: it.word.asc, desc: it.word.desc });
      }
    }
  }
  for (const g of groups) {
    const xh = c.xh * g.size;
    if (g.kind === 'hl') {
      const y = base - 0.55 * xh + c.lineDrift(g.x1);
      handLine(c, g.x1 - 0.2 * xh, y, g.x2 + 0.2 * xh, y + c.rng.gauss(0.08 * xh), 'highlighter', 1.55 * xh, c.hl);
    } else if (g.kind === 'ul') {
      const y = base + Math.max(0.28 * xh, Math.min(g.desc, 0.45 * xh) + 0.08 * xh) + c.lineDrift(g.x1);
      handLine(c, g.x1 - 0.1 * xh, y, g.x2 + 0.15 * xh, y + c.rng.gauss(0.06 * xh));
    } else {
      const top = base - Math.max(1.75 * xh, g.asc + 0.3 * xh);
      const bot = base + Math.max(0.55 * xh, g.desc + 0.25 * xh);
      const l = g.x1 - 0.35 * xh;
      const r = g.x2 + 0.35 * xh;
      handLine(c, l, top, r, top);
      handLine(c, r, top, r, bot);
      handLine(c, r, bot, l, bot);
      handLine(c, l, bot, l, top);
    }
  }
}

// ---------------------------------------------------------------- formulas

/** A display formula ($$…$$): fractions get the bar on a paper line, systems one row per line. */
function mathBlock(c: Ctx, tex: string, indent: number) {
  const g = c.g;
  const center = c.w.align === 'center';
  let mxh = c.xh;
  const make = () => layoutMath(tex, { display: true, font: c.font, rowPitch: g.pitch / mxh });
  let box = make();
  const full = g.right - g.left;
  let x = g.left + indent;
  if (box.w * mxh > g.right - x) x = Math.max(g.left, g.right - box.w * mxh);
  if (box.w * mxh > full) {
    // too wide: wrap a one-line formula like text, else write it smaller
    if (!box.rows) {
      const chunks = layoutMathChunks(tex, { display: true, font: c.font });
      if (chunks.length > 1 && Math.max(...chunks.map((ch) => ch.box.w * mxh)) <= full - indent) {
        flow(c, [{ text: '', math: { tex, display: true } }], { x: g.left, wrapX: g.left + indent, right: g.right, sizeMul: 1 });
        return;
      }
    }
    mxh = Math.max(0.55 * c.xh, (full / box.w) * 0.98);
    box = make();
    x = g.left;
  }
  const rows = box.rows ?? [{ base: 0, asc: box.asc, desc: box.desc }];
  const tall = rows.some((r) => r.asc > 1.62 || r.desc > 0.62);
  const baseAt = (n: number) => (tall ? lineY(c, n) + AXIS * mxh : textBaseline(c, mxh / c.xh, n));
  const prevBottom = () => (c.line <= c.startLine ? -Infinity : center ? lineY(c, c.line - 1) : lineY(c, c.line - 1) + c.descH * c.xh);
  let n = c.line;
  while (baseAt(n) - box.asc * mxh < prevBottom() + 0.1 * c.xh) n++;
  const limit = g.lastLine + (center ? 0.1 : 0.5) * c.xh;
  if (baseAt(n) + box.desc * mxh > limit && c.line > c.startLine) {
    newPage(c);
    n = c.line;
  }
  newLineDrift(c);
  const base = baseAt(n);
  emitMath(c, box, x, base, mxh);
  const bottom = base + box.desc * mxh;
  let next = n + 1;
  while (textTop(c, next) < bottom + 0.1 * c.xh) next++;
  c.line = next - 1;
}

// ---------------------------------------------------------------- tables

const NUMERIC = /^[-+−±]?\s*\d[\d.,\s]*(\/\d+)?\s*[%°€$]?$/;

function numericColumn(rows: Run[][][], ci: number): boolean {
  let seen = 0;
  for (const r of rows.slice(1)) {
    const cell = r[ci] ?? [];
    const t = cell.map((x) => x.text).join('').trim();
    if (!t) continue;
    if (!(NUMERIC.test(t) || (cell.length === 1 && cell[0].math && t.length <= 10))) return false;
    seen++;
  }
  return seen > 0;
}

/** Writes a table starting at c.line; leaves c.line on the table's last text line. */
function table(c: Ctx, b: Extract<Block, { type: 'table' }>) {
  const { rows } = b;
  const cols = Math.max(...rows.map((r) => r.length));
  const style = c.w.tableStyle;
  const left = c.g.left;
  const avail = c.g.right - left;
  const center = c.w.align === 'center';
  const align: CellAlign[] = Array.from({ length: cols }, (_, ci) => b.align?.[ci] ?? (numericColumn(rows, ci) ? 'c' : 'l'));
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

  const measure = (sizeMul: number) => {
    const pad = 0.7 * c.xh * sizeMul;
    // the cells are written again later with fresh variation: leave a little slack
    const slack = (w: number) => (w ? w * 1.06 + 0.3 * c.xh * sizeMul : 0);
    const cells = Array.from({ length: cols }, (_, ci) =>
      rows.map((r) => {
        const toks = tokens(c, r[ci] ?? [], sizeMul);
        return { full: slack(naturalWidth(toks)), word: slack(Math.max(0, ...toks.map((t) => t.word.width))) };
      }),
    );
    return {
      pad,
      full: cells.map((col) => Math.max(2.2 * c.xh, ...col.map((x) => x.full + 2 * pad))),
      min: cells.map((col) => Math.max(2.2 * c.xh, ...col.map((x) => Math.min(x.word, 8 * c.xh) + 2 * pad))),
    };
  };
  // too wide: write a bit smaller first (not below 80 %), then wrap inside the cells
  let sizeMul = 1;
  let m = measure(1);
  if (sum(m.full) > avail) {
    sizeMul = Math.max(0.8, avail / sum(m.full));
    m = measure(sizeMul);
  }
  let widths = m.full;
  if (sum(widths) > avail) {
    const minSum = sum(m.min);
    if (minSum >= avail) widths = m.min.map((w) => (w / minSum) * avail);
    else {
      const want = sum(m.full) - minSum;
      widths = m.min.map((w, i) => w + ((m.full[i] - w) / want) * (avail - minSum));
    }
  }
  const xs = [left];
  for (const w of widths) xs.push(xs[xs.length - 1] + w);
  const ruleAbove = (line: number) => (center ? lineY(c, line) - c.rowH / 2 - c.g.pitch / 2 : lineY(c, line - 1) + 0.32 * c.g.pitch);

  let ys: number[] = [ruleAbove(c.line)];
  let firstPart = true;
  const drawBorders = () => {
    const last = ys.length - 1;
    ys.forEach((y, i) => {
      const outer = i === 0 || i === last;
      const headerLine = firstPart && i === 1;
      if (style === 'grid' || (style === 'inner' && !outer) || (style === 'header' && headerLine)) handLine(c, left, y, xs[cols], y);
    });
    xs.forEach((x, i) => {
      const outer = i === 0 || i === cols;
      if (style === 'grid' || ((style === 'inner' || style === 'header') && !outer)) handLine(c, x, ys[0], x, ys[last]);
    });
  };

  rows.forEach((row, ri) => {
    // write the row's cells into a scratch page without page breaks, then place it
    const page = c.page;
    const g = c.g;
    c.g = { ...g, lastLine: Infinity };
    const start = c.line;
    let lines = 1;
    const strokes: PageStroke[] = [];
    for (let ci = 0; ci < cols; ci++) {
      c.page = { strokes: [] };
      c.line = start;
      const cell = row[ci] ?? [];
      const runs = ri === 0 ? cell.map((r) => ({ ...r, bold: false })) : cell;
      const used = flow(c, runs, {
        x: xs[ci] + m.pad,
        wrapX: xs[ci] + m.pad,
        right: xs[ci + 1] - m.pad,
        sizeMul,
        align: align[ci],
        underlineAll: ri === 0 && style === 'none',
      });
      lines = Math.max(lines, used);
      strokes.push(...c.page.strokes);
    }
    c.g = g;
    c.page = page;
    c.line = start;
    if (lineY(c) + (lines - 1) * g.pitch > g.lastLine + 0.1 && start > c.startLine + 1) {
      // row does not fit: close this page's part of the table and continue on a new page
      drawBorders();
      newPage(c);
      if (!center) c.line++;
      firstPart = false;
      const dy = (c.line - start) * g.pitch;
      for (const s of strokes) s.points = s.points.map((p) => ({ ...p, y: p.y + dy }));
      ys = [ruleAbove(c.line)];
    }
    c.page.strokes.push(...strokes);
    c.line += lines - 1;
    ys.push(ruleAbove(c.line + 1));
    c.line++;
  });
  c.line--;
  drawBorders();
}

// ---------------------------------------------------------------- mind maps

function mindmapPen(c: Ctx): MindmapPen {
  const center = c.w.align === 'center';
  c.lineDrift = () => 0;
  return {
    xh: c.xh,
    rng: c.rng,
    messiness: c.w.messiness,
    tokens: (runs, sizeMul) => tokens(c, runs, sizeMul),
    emitWord: (word, x, baseline) => emitWord(c, word, x, baseline),
    path: (pts) => handPath(c, pts),
    area: () => ({
      top: c.line <= c.startLine ? textTop(c, c.line) : textTop(c, c.line) + 0.2 * c.xh,
      bottom: c.g.lastLine + (center ? 0 : 0.5 * c.xh),
      left: c.g.left,
      right: c.g.right,
      atTop: c.line <= c.startLine,
    }),
    newPage: () => newPage(c),
    finish: (bottom) => {
      let next = c.line + 1;
      while (textTop(c, next) < bottom + 0.3 * c.xh) next++;
      c.line = next - 1;
    },
  };
}

// ---------------------------------------------------------------- blocks

export function layoutBlocks(blocks: Block[], profile: Profile | null, paper: PaperSettings, settings: WritingSettings): RenderedDocument {
  const w: WritingSettings = { ...DEFAULT_WRITING, ...settings };
  const g = geometry(paper, w.lineSpacing);
  const rng = makeRng(w.seed);
  const glyphs = new Glyphs(profile, rng, w.align !== 'raw');
  const rowH = g.pitch / w.lineSpacing;
  const ruled = paper.kind === 'ruled' || paper.kind === 'ruled-narrow' || paper.kind === 'ruled-wide';
  // centred writing on ruled paper uses the rows *between* lines, so start below the first line
  const startLine = w.align === 'center' && ruled ? 1 : 0;
  const first: RenderedPage = { strokes: [] };
  const c: Ctx = {
    w,
    g,
    rng,
    glyphs,
    font: { glyph: (ch) => glyphs.get(ch) },
    xh: g.cell ? 5 * (72 / 25.4) * 0.42 * w.size : rowH * 0.36 * w.size,
    rowH,
    startLine,
    capH: Math.max(1.1, Math.min(1.8, -glyphs.metrics.capTop)),
    descH: Math.max(0.25, Math.min(0.7, glyphs.metrics.descBottom)),
    pages: [first],
    page: first,
    line: startLine,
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
      if (c.line > c.startLine) c.line++; // one empty line, but never at the top of a page
      prev = 'blank';
      continue;
    }
    const spaced = b.type === 'heading' || b.type === 'table' || b.type === 'mindmap';
    if (spaced && c.line > c.startLine && prev && prev !== 'blank') c.line++;
    newPageIfNeeded(c, b.type === 'table' ? 2 : 1);
    if (b.type === 'table' && c.line === c.startLine && w.align !== 'center') c.line++; // room for the top rule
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
        flow(c, b.runs, { x: textX, wrapX: textX, right: g.right, sizeMul: 1, onFirstLine: (base) => emitWord(c, mw, x, base) });
        break;
      }
      case 'math':
        mathBlock(c, b.tex, indentStep);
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
        const y = w.align === 'center' ? lineY(c) - c.rowH / 2 : lineY(c) - 0.4 * c.g.pitch;
        handLine(c, g.left, y, g.right, y);
        break;
      }
      case 'table':
        table(c, b);
        break;
      case 'mindmap':
        layoutMindmap(mindmapPen(c), b.root);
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
