// Core data model. Pure TypeScript, no DOM: reusable by a later native iPad wrapper.

/** One sampled pen point. In glyph space: x/y in x-height units (baseline y=0, y down). */
export interface InkPoint {
  x: number;
  y: number;
  /** pressure 0..1 (0.5 when the device reports none) */
  p: number;
  /** ms since stroke start */
  t: number;
}

export interface GlyphStroke {
  points: InkPoint[];
}

/** One handwritten sample of one character. */
export interface GlyphVariant {
  id: string;
  strokes: GlyphStroke[];
  /** ink bounds in glyph space, cached at capture time */
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  createdAt: number;
}

/** A person's handwriting: up to N variants per character. */
export interface Profile {
  id: string;
  name: string;
  version: 1;
  createdAt: number;
  updatedAt: number;
  glyphs: Record<string, GlyphVariant[]>;
}

// ---------- page output ----------

export type PenKind = 'ballpoint' | 'fountain' | 'brush' | 'highlighter';

export interface RGBA {
  r: number; // 0..1
  g: number;
  b: number;
  a: number;
}

/** A finished stroke on a page, in page points (1/72 in), origin top-left, y down. */
export interface PageStroke {
  pen: PenKind;
  color: RGBA;
  /** nominal width in pt */
  width: number;
  /** x, y in pt; w = width at that point in pt (pressure already applied) */
  points: { x: number; y: number; w: number }[];
}

export interface RenderedPage {
  strokes: PageStroke[];
}

export interface RenderedDocument {
  title: string;
  pages: RenderedPage[];
  /** characters that had no glyph in the profile (rendered with the fallback font) */
  missing: string[];
}
