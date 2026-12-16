// Glyph lookup for writing: the user's own handwriting first, then composed accents,
// built-in hand-drawn symbols, look-alike letters and finally the demo font.
// Optionally evens out each written letter on the baseline ("mittig").
import demoFont from '../demo-font.json';
import type { GlyphStroke, GlyphVariant, Profile } from '../model';
import type { Rng } from '../rng';
import { LOOKALIKE, hasSymbol, symbolStrokes } from './symbols';

type DemoGlyph = { adv: number; strokes: number[][] };
const DEMO = demoFont as unknown as Record<string, DemoGlyph>;
const demoCache = new Map<string, GlyphVariant>();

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

const variantOf = (id: string, strokes: GlyphStroke[]): GlyphVariant => ({ id, strokes, ...bounds(strokes), createdAt: 0 });

export function demoVariant(ch: string): GlyphVariant | undefined {
  const d = DEMO[ch];
  if (!d || d.strokes.length === 0) return undefined;
  let v = demoCache.get(ch);
  if (!v) {
    const strokes = d.strokes.map((s) => ({
      points: Array.from({ length: s.length / 2 }, (_, i) => ({ x: s[i * 2], y: s[i * 2 + 1], p: 0.5, t: i * 16 })),
    }));
    v = variantOf(`demo-${ch}`, strokes);
    demoCache.set(ch, v);
  }
  return v;
}

const symbolCache = new Map<string, GlyphVariant>();
function symbolVariant(ch: string): GlyphVariant | undefined {
  let v = symbolCache.get(ch);
  if (!v) {
    const s = symbolStrokes(ch);
    if (!s) return undefined;
    v = variantOf(`sym-${ch}`, s);
    symbolCache.set(ch, v);
  }
  return v;
}

/** Stand-ins when a character was not written during setup (typographic -> handwritten). */
export const SUBSTITUTES: Record<string, string> = {
  '–': '-', '—': '-', '‐': '-', '‑': '-',
  '„': '"', '“': '"', '”': '"', '«': '"', '»': '"', '‚': "'", '‘': "'", '’': "'", '´': "'", '`': "'",
  '•': '-', ' ': ' ', ' ': ' ', ' ': ' ',
};

const COMBINING: Record<string, string> = {
  '́': '´', '̀': '`', '̂': 'ˆ', '̈': '¨', '̃': '˜', '̧': '¸', '̊': '˚', '̌': 'ˇ',
};

const DOUBLE_STRUCK: Record<string, string> = { ℝ: 'R', ℕ: 'N', ℤ: 'Z', ℚ: 'Q', ℂ: 'C', ℙ: 'P' };

/** letters by how they sit on the line (for evening them out) */
const X_LETTERS = new Set('acemnorsuvwxzäöüæœøñ'.split(''));
const BASE_LETTERS = new Set('bdhiklt0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÜßÆŒØ'.split(''));
const DESC_LETTERS = new Set('gpqy'.split(''));
/** signs that belong in the middle of the x-height (+ = < …), wherever they were written in the box */
const MID_SIGNS = new Set('+-−–=±∓×·÷<>≤≥≠≈≡~→←↔⇒⇐⇔'.split(''));

export interface GlyphPiece {
  v: GlyphVariant;
  /** offset of this piece's ink (left edge / own y) relative to the base glyph, glyph units */
  ax: number;
  ay: number;
}

export interface GlyphInfo {
  pieces: GlyphPiece[];
  /** union ink box in glyph units, x measured from the base glyph's left ink edge */
  w: number;
  minY: number;
  maxY: number;
  /** vertical correction (glyph units) that puts this written letter evenly on the line */
  dy: number;
}

const median = (xs: number[], fallback: number) => {
  if (!xs.length) return fallback;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

export class Glyphs {
  missing = new Set<string>();
  private last = new Map<string, number>();
  /** typical tops/bottoms of the user's writing (glyph units) */
  readonly metrics: { xTop: number; capTop: number; descBottom: number };

  constructor(
    private profile: Profile | null,
    private rng: Rng,
    private even = false,
  ) {
    const variants = (ch: string): GlyphVariant[] => (profile ? profile.glyphs[ch] ?? [] : [demoVariant(ch)].filter((v) => !!v));
    const all = (set: Iterable<string>, f: (v: GlyphVariant) => number) => [...set].flatMap((ch) => variants(ch).map(f));
    this.metrics = {
      xTop: median(all(X_LETTERS, (v) => v.minY), -1),
      capTop: median(all('ABCDEFHKLMNPRTUVWXYZ', (v) => v.minY), -1.4),
      descBottom: median(all(DESC_LETTERS, (v) => v.maxY), 0.45),
    };
  }

  private own(ch: string) {
    return this.profile?.glyphs[ch]?.length ? this.profile.glyphs[ch] : undefined;
  }

  has(ch: string) {
    return !!this.own(ch);
  }

  /** can this character be written without falling back to the demo font? */
  available(ch: string, depth = 0): boolean {
    if (!this.profile) return !!DEMO[ch]?.strokes.length || hasSymbol(ch) || (LOOKALIKE[ch] !== undefined && depth < 2 && this.available(LOOKALIKE[ch], depth + 1));
    if (this.own(ch)) return true;
    const nfd = ch.normalize('NFD');
    if (nfd.length === 2 && COMBINING[nfd[1]] && this.has(nfd[0]) && this.has(COMBINING[nfd[1]])) return true;
    if (DOUBLE_STRUCK[ch] || hasSymbol(ch)) return true;
    return LOOKALIKE[ch] !== undefined && depth < 2 && this.available(LOOKALIKE[ch], depth + 1);
  }

  /** The glyph for one character, or null for characters without ink (spaces). */
  get(ch: string, depth = 0): GlyphInfo | null {
    if (!ch.trim()) return null;
    const own = this.own(ch);
    if (own) {
      const v = this.pick(ch, own);
      return this.info([{ v, ax: 0, ay: 0 }], this.even ? this.evenOut(ch, v) : 0);
    }
    if (this.profile) {
      const nfd = ch.normalize('NFD');
      if (nfd.length === 2 && COMBINING[nfd[1]] && this.has(nfd[0]) && this.has(COMBINING[nfd[1]])) {
        const base = this.pick(nfd[0], this.own(nfd[0])!);
        const acc = this.pick(COMBINING[nfd[1]], this.own(COMBINING[nfd[1]])!);
        const ax = (base.maxX - base.minX - (acc.maxX - acc.minX)) / 2;
        const ay = Math.min(base.minY, this.metrics.xTop) - 0.15 - acc.maxY;
        return this.info([{ v: base, ax: 0, ay: 0 }, { v: acc, ax, ay }], this.even ? this.evenOut(nfd[0], base) : 0);
      }
      // a look-alike the user did write (− -> -, ο -> o)
      const look = LOOKALIKE[ch];
      if (look && depth < 2 && this.available(look)) return this.get(look, depth + 1);
    }
    if (DOUBLE_STRUCK[ch]) {
      const base = this.get(DOUBLE_STRUCK[ch], depth + 1);
      if (base) {
        const v = base.pieces[0].v;
        const x = v.minX + 0.16 * (v.maxX - v.minX);
        const extra = { points: [0, 1, 2, 3].map((k) => ({ x: x + 0.01 * (k % 2), y: v.minY + ((v.maxY - v.minY) * k) / 3, p: 0.5, t: k * 20 })) };
        return this.info([{ v: variantOf(`${v.id}-ds`, [...v.strokes, extra]), ax: 0, ay: 0 }], base.dy);
      }
    }
    const sym = symbolVariant(ch);
    if (sym) return this.info([{ v: sym, ax: 0, ay: 0 }], 0);
    const look = LOOKALIKE[ch];
    if (look && depth < 2) {
      const g = this.get(look, depth + 1);
      if (g) return g;
    }
    if (this.profile) this.missing.add(ch);
    const d = demoVariant(ch) ?? demoVariant(ch.normalize('NFD')[0]) ?? demoVariant('?');
    return d ? this.info([{ v: d, ax: 0, ay: 0 }], 0) : null;
  }

  private info(pieces: GlyphPiece[], dy: number): GlyphInfo {
    const b = pieces[0].v;
    let w = b.maxX - b.minX, minY = b.minY;
    for (const p of pieces.slice(1)) {
      w = Math.max(w, p.ax + (p.v.maxX - p.v.minX));
      minY = Math.min(minY, p.v.minY + p.ay);
    }
    return { pieces, w, minY, maxY: b.maxY, dy };
  }

  /** shift that puts this variant where the user's letters usually sit */
  private evenOut(ch: string, v: GlyphVariant): number {
    let d = 0;
    if (X_LETTERS.has(ch) || BASE_LETTERS.has(ch)) d = -v.maxY;
    else if (DESC_LETTERS.has(ch)) d = this.metrics.xTop - v.minY;
    else if (ch === 'j') d = this.metrics.descBottom - v.maxY;
    else if (MID_SIGNS.has(ch)) return Math.max(-0.7, Math.min(0.7, this.metrics.xTop / 2 - (v.minY + v.maxY) / 2));
    else return 0;
    return Math.max(-0.4, Math.min(0.4, d));
  }

  private pick(ch: string, vs: GlyphVariant[]): GlyphVariant {
    if (vs.length === 1) return vs[0];
    let k = this.rng.int(vs.length);
    if (k === this.last.get(ch)) k = (k + 1 + this.rng.int(vs.length - 1)) % vs.length;
    this.last.set(ch, k);
    return vs[k];
  }
}
