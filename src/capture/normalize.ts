// Converts strokes written in a setup box (screen pixels) into glyph space:
// x-height = 1 unit, baseline y = 0, y down. Pure functions (unit-tested).
import { bounds } from '../core/glyphs/glyphs';
import type { GlyphStroke, GlyphVariant, InkPoint } from '../core/model';
import { uuid } from '../core/rng';

/** Guide lines inside a box, as fractions of the box height. */
export const GUIDES = {
  cap: 0.2, // top of capitals / ascenders
  mid: 0.43, // x-height line
  base: 0.66, // baseline
  desc: 0.89, // descender line
};

export interface BoxPx {
  width: number;
  height: number;
}

export function xHeightPx(box: BoxPx): number {
  return (GUIDES.base - GUIDES.mid) * box.height;
}

/** box-local pixel point -> glyph space */
export function toGlyphSpace(p: { x: number; y: number; p: number; t: number }, box: BoxPx): InkPoint {
  const xh = xHeightPx(box);
  return {
    x: +(p.x / xh).toFixed(4),
    y: +((p.y - GUIDES.base * box.height) / xh).toFixed(4),
    p: +p.p.toFixed(3),
    t: Math.round(p.t),
  };
}

/** glyph space -> box-local pixels (to show saved variants in their box) */
export function toBoxSpace(p: InkPoint, box: BoxPx): { x: number; y: number } {
  const xh = xHeightPx(box);
  return { x: p.x * xh, y: p.y * xh + GUIDES.base * box.height };
}

/** Removes duplicate samples and very short jitter so variants stay small. */
export function cleanStroke(points: InkPoint[]): InkPoint[] {
  if (points.length < 2) return points;
  const out = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const l = out[out.length - 1];
    if (Math.hypot(points[i].x - l.x, points[i].y - l.y) > 0.012 || i === points.length - 1) out.push(points[i]);
  }
  return out;
}

export function makeVariant(strokes: GlyphStroke[]): GlyphVariant {
  const cleaned = strokes.map((s) => ({ points: cleanStroke(s.points) })).filter((s) => s.points.length > 0);
  return { id: uuid(), strokes: cleaned, ...bounds(cleaned), createdAt: Date.now() };
}

/** Variants whose size is far off the others (e.g. a slip of the pen) — shown as a hint. */
export function outliers(vs: GlyphVariant[]): Set<string> {
  const out = new Set<string>();
  if (vs.length < 4) return out;
  const h = vs.map((v) => v.maxY - v.minY).sort((a, b) => a - b);
  const med = h[Math.floor(h.length / 2)];
  for (const v of vs) {
    const r = (v.maxY - v.minY) / (med || 1);
    if (r > 1.6 || r < 0.55) out.add(v.id);
  }
  return out;
}
