import { describe, expect, it } from 'vitest';
import { GUIDES, makeVariant, outliers, toBoxSpace, toGlyphSpace, xHeightPx } from '../src/capture/normalize';
import { DEFAULT_WRITING, layoutText } from '../src/core/layout';
import type { Profile } from '../src/core/model';
import { DEFAULT_PAPER } from '../src/core/paper';

const box = { width: 150, height: 170 };

describe('setup boxes -> glyph space', () => {
  it('maps baseline to y=0 and the dashed line to y=-1', () => {
    const base = toGlyphSpace({ x: 0, y: GUIDES.base * box.height, p: 0.5, t: 0 }, box);
    const mid = toGlyphSpace({ x: xHeightPx(box), y: GUIDES.mid * box.height, p: 0.5, t: 0 }, box);
    expect(base.y).toBeCloseTo(0, 3);
    expect(mid.y).toBeCloseTo(-1, 3);
    expect(mid.x).toBeCloseTo(1, 3);
  });

  it('round-trips back to box pixels', () => {
    const p = { x: 42, y: 77, p: 0.3, t: 12 };
    const back = toBoxSpace(toGlyphSpace(p, box), box);
    expect(back.x).toBeCloseTo(42, 1);
    expect(back.y).toBeCloseTo(77, 1);
  });

  it('builds a variant with bounds and drops duplicate samples', () => {
    const pts = [0, 0, 0.001, 0.5, 0.5, 1].map((v, i) => ({ x: v, y: -v, p: 0.5, t: i }));
    const v = makeVariant([{ points: pts }]);
    expect(v.strokes[0].points.length).toBeLessThan(pts.length);
    expect(v.minX).toBe(0);
    expect(v.maxX).toBe(1);
    expect(v.minY).toBe(-1);
  });

  it('flags a variant that is much bigger than the others', () => {
    const mk = (h: number) => makeVariant([{ points: [{ x: 0, y: 0, p: 0.5, t: 0 }, { x: 0.5, y: -h, p: 0.5, t: 1 }] }]);
    const vs = [mk(1), mk(1.05), mk(0.95), mk(1), mk(2.4)];
    expect([...outliers(vs)]).toEqual([vs[4].id]);
  });
});

describe('own handwriting in the layout', () => {
  const stroke = (h: number) => makeVariant([{ points: [{ x: 0, y: 0, p: 0.5, t: 0 }, { x: 0.4, y: -h, p: 0.5, t: 5 }, { x: 0.8, y: 0, p: 0.5, t: 9 }] }]);
  const profile: Profile = {
    id: 'p', name: 'Test', version: 1, createdAt: 0, updatedAt: 0,
    glyphs: { a: [stroke(1), stroke(1.05)], b: [stroke(1.4)], '-': [stroke(0.1)] },
  };

  it('uses written glyphs and reports the rest as missing', () => {
    const doc = layoutText('ab ba Q', profile, DEFAULT_PAPER, DEFAULT_WRITING);
    expect(doc.missing).toEqual(['Q']);
  });

  it('writes a typographic dash with the written hyphen instead of reporting it', () => {
    const doc = layoutText('a – b — a', profile, DEFAULT_PAPER, DEFAULT_WRITING);
    expect(doc.missing).toEqual([]);
  });
});
