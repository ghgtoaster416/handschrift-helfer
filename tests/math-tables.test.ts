import { describe, expect, it } from 'vitest';
import { DEFAULT_WRITING, layoutText } from '../src/core/layout';
import { layoutMath, type MathFont } from '../src/core/math/mathlayout';
import { parseTex } from '../src/core/math/tex';
import { DEFAULT_PAPER, geometry } from '../src/core/paper';
import { toMindmap, toTable } from '../src/core/text/convert';
import { parseBlocks } from '../src/core/text/parse';
import { Glyphs } from '../src/core/glyphs/glyphs';
import { makeRng } from '../src/core/rng';

const glyphs = new Glyphs(null, makeRng(1));
const font: MathFont = { glyph: (ch) => glyphs.get(ch) };
const box = (tex: string, display = true, rowPitch?: number) => layoutMath(tex, { display, font, rowPitch });

describe('maths parser', () => {
  it('reads fractions, roots, scripts and environments', () => {
    const f = parseTex('\\frac{a+b}{2}').node;
    expect(f.t).toBe('frac');
    const r = parseTex('\\sqrt[3]{x}').node;
    expect(r.t === 'sqrt' && r.index).toBeTruthy();
    const s = parseTex('x_1^2').node;
    expect(s.t === 'scripts' && s.sub && s.sup).toBeTruthy();
    const c = parseTex('\\begin{cases} x + y = 2 \\\\ x - y = 0 \\end{cases}').node;
    expect(c.t).toBe('delim');
    expect(c.t === 'delim' && c.body.t === 'array' && c.body.rows.length).toBe(2);
    const m = parseTex('a &= b \\\\ &= c');
    expect(m.multiline).toBe(true);
    expect(m.node.t === 'array' && m.node.rows.length).toBe(2);
  });
  it('keeps the spaces in \\text and understands \\ce', () => {
    const t = parseTex('v = 5\\,\\text{m pro s}').node;
    expect(t.t === 'row' && t.items.some((i) => i.t === 'text' && i.s === 'm pro s')).toBe(true);
    const ce = parseTex('\\ce{H2O}').node;
    expect(JSON.stringify(ce)).toContain('"sub"');
  });
});

describe('maths layout', () => {
  it('stacks a fraction: numerator above, denominator below the bar', () => {
    const b = box('\\frac{1}{2}');
    expect(b.asc).toBeGreaterThan(1.2);
    expect(b.desc).toBeGreaterThan(0.6);
    expect(b.items.some((i) => i.k === 'p')).toBe(true); // the bar
  });
  it('draws a root sign and puts limits under a sum in display style only', () => {
    expect(box('\\sqrt{x}').items.filter((i) => i.k === 'p')).toHaveLength(1);
    const display = box('\\sum_{k=1}^{n} k');
    const inline = box('\\sum_{k=1}^{n} k', false);
    expect(display.desc).toBeGreaterThan(inline.desc);
  });
  it('puts the rows of an equation system onto the paper lines', () => {
    const b = box('\\begin{cases} 2x + 3y = 12 \\\\ x - y = 1 \\end{cases}', true, 2.8);
    expect(b.rows?.map((r) => r.base)).toEqual([0, 2.8]);
  });
  it('grows parentheses around tall content', () => {
    const small = box('(x)');
    const tall = box('(\\frac{1}{x})');
    expect(tall.asc + tall.desc).toBeGreaterThan(small.asc + small.desc + 0.8);
  });
});

describe('formulas, tables and mind maps on the page', () => {
  const w = { ...DEFAULT_WRITING, seed: 2 };
  it('writes a display formula with the bar on a paper line', () => {
    const doc = layoutText('$$\\frac{a}{b}$$', null, DEFAULT_PAPER, w);
    const g = geometry(DEFAULT_PAPER);
    const flat = doc.pages[0].strokes.filter((s) => {
      const ys = s.points.map((p) => p.y);
      const xs = s.points.map((p) => p.x);
      return Math.max(...ys) - Math.min(...ys) < 2 && Math.max(...xs) - Math.min(...xs) > 4;
    });
    expect(flat.length).toBeGreaterThan(0);
    const y = flat[0].points[0].y;
    const offLine = Math.abs(((y - g.firstLine) / g.pitch) - Math.round((y - g.firstLine) / g.pitch)) * g.pitch;
    expect(offLine).toBeLessThan(1.5);
  });
  it('reads table column alignment and keeps |x| inside formulas', () => {
    const [t] = parseBlocks('| a | $|x|$ |\n|:--|--:|\n| 1 | 2 |');
    expect(t.type === 'table' && t.align).toEqual(['l', 'r']);
    expect(t.type === 'table' && t.rows[0]).toHaveLength(2);
  });
  it('writes every table style without leaving the page', () => {
    for (const tableStyle of ['grid', 'inner', 'header', 'none'] as const) {
      const doc = layoutText('| A | B |\n|---|---|\n| 1 | 2<br>3 |', null, DEFAULT_PAPER, { ...w, tableStyle });
      expect(doc.pages[0].strokes.length).toBeGreaterThan(4);
    }
  });
  it('turns lists into tables and mind maps', () => {
    const comparison = toTable('## Tier\n- Zellwand: nein\n- Vakuole: klein\n## Pflanze\n- Zellwand: ja\n- Vakuole: groß');
    expect(comparison).toContain('| Merkmal | Tier | Pflanze |');
    expect(comparison).toContain('| Vakuole | klein | groß |');
    expect(toTable('Name\tAlter\nLena\t15\nTom\t16')).toContain('| Lena | 15 |');
    const map = toMindmap('# Zelle\n- **Zellkern:** DNA, Kernhülle\n- **Mitochondrien:** Zellatmung');
    expect(map).toBe('```mindmap\nZelle\n  Zellkern\n    DNA\n    Kernhülle\n  Mitochondrien\n    Zellatmung\n```');
    const [mm] = parseBlocks(map!);
    expect(mm.type === 'mindmap' && mm.root.children.length).toBe(2);
    const doc = layoutText(map!, null, DEFAULT_PAPER, w);
    expect(doc.pages[0].strokes.length).toBeGreaterThan(20);
  });
  it('centres letters between the lines or puts them on the line', () => {
    const g = geometry({ ...DEFAULT_PAPER, kind: 'ruled' });
    const bottom = (align: 'center' | 'line') => {
      const doc = layoutText('mamma', null, { ...DEFAULT_PAPER, kind: 'ruled' }, { ...w, align, messiness: 0 });
      return Math.max(...doc.pages[0].strokes.flatMap((s) => s.points.map((p) => p.y)));
    };
    // on the line: letters end at a ruling line; centred: clearly above the next line
    expect(Math.abs(bottom('line') - g.firstLine)).toBeLessThan(1.5);
    const c = bottom('center');
    const next = g.firstLine + g.pitch;
    expect(next - c).toBeGreaterThan(0.2 * g.pitch);
  });
});
