import { describe, expect, it } from 'vitest';
import { Glyphs } from '../src/core/glyphs/glyphs';
import { isTexCommand } from '../src/core/math/tex';
import type { GlyphVariant, Profile } from '../src/core/model';
import { makeRng } from '../src/core/rng';
import { splitNakedTex } from '../src/core/text/nakedtex';
import { parseBlocks, type Block, type Run } from '../src/core/text/parse';

const runsOf = (b: Block): Run[] =>
  b.type === 'paragraph' || b.type === 'heading' || b.type === 'item' ? b.runs : b.type === 'table' ? b.rows.flat(2) : [];
const formulas = (s: string) => splitNakedTex(s).filter((p) => p.tex).map((p) => p.tex);
const plain = (s: string) => parseBlocks(s).flatMap(runsOf).filter((r) => !r.math).map((r) => r.text).join('');
const kinds = (s: string) => parseBlocks(s).filter((b) => b.type !== 'blank').map((b) => b.type);

/** The bug from the iPad: everything Claude wrote, pasted without $ signs. */
const IPAD = String.raw`\begin{align*}
a_1 x + b_1 y &= c_1 \\
a_2 x + b_2 y &= c_2
\end{align*}

\begin{align*}
a_1 x + b_1 y + c_1 z &= d_1 \\
a_2 x + b_2 y + c_2 z &= d_2 \\
a_3 x + b_3 y + c_3 z &= d_3
\end{align*}

A \cdot \vec{x} = \vec{b}`;

describe('formulas pasted without $…$', () => {
  it('sets the last line from the iPad photo as a formula', () => {
    const blocks = parseBlocks(IPAD).filter((b) => b.type !== 'blank');
    expect(blocks.map((b) => b.type)).toEqual(['math', 'math', 'math']);
    expect(blocks[2]).toEqual({ type: 'math', tex: String.raw`A \cdot \vec{x} = \vec{b}` });
    expect(plain(IPAD)).toBe('');
  });

  it('recognises whole lines of maths', () => {
    for (const line of [
      String.raw`x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}`,
      'f(x) = x^2 + 3x - 4',
      String.raw`\int_0^1 x^2 \, dx = \frac{1}{3}`,
      String.raw`\vec{x} = A^{-1} \vec{b}.`,
      String.raw`\lim_{n \to \infty} \left(1 + \frac{1}{n}\right)^n = e`,
      String.raw`\Delta G = \Delta H - T \Delta S`,
      'x_1 + x_2 = 5',
      String.raw`\begin{pmatrix} 1 & 2 \\ 3 & 4 \end{pmatrix} \vec{v} = \lambda \vec{v}`,
    ]) {
      expect(kinds(line), line).toEqual(['math']);
    }
  });

  it('keeps a system written without \\begin together', () => {
    const blocks = parseBlocks('2x + 3y &= 12 \\\\\nx - y &= 1\n\nDanach Text.');
    expect(blocks[0]).toEqual({ type: 'math', tex: '2x + 3y &= 12 \\\\\nx - y &= 1' });
    expect(blocks.at(-1)?.type).toBe('paragraph');
  });

  it('turns formulas inside sentences into inline maths', () => {
    expect(formulas(String.raw`Die Lösung ist \vec{x} = A^{-1} \vec{b}, also eindeutig.`)).toEqual([String.raw`\vec{x} = A^{-1} \vec{b}`]);
    expect(formulas(String.raw`Für \alpha = 30° gilt \sin \alpha = \frac{1}{2}.`)).toEqual([String.raw`\alpha = 30°`, String.raw`\sin \alpha = \frac{1}{2}`]);
    expect(formulas('Die Fläche ist A = r^2 \\cdot \\pi (Kreis).')).toEqual(['A = r^2 \\cdot \\pi']);
    expect(formulas(String.raw`(siehe \vec{v})`)).toEqual([String.raw`\vec{v}`]);
    expect(formulas(String.raw`Es gilt v = 5\,\text{m pro s} im Mittel.`)).toEqual([String.raw`v = 5\,\text{m pro s}`]);
    expect(formulas('Wachstum um 50% bei x^2')).toEqual(['x^2']);
  });

  it('works in list items, headings, tables and next to Markdown', () => {
    const md = String.raw`## Lösung von A \cdot \vec{x} = \vec{b}
- **Schritt 1:** \det(A) \neq 0 prüfen
1. x_1 = 2

| Größe | Formel |
|---|---|
| Kraft | F = m \cdot a |`;
    expect(plain(md)).not.toMatch(/\\[A-Za-z]/);
    expect(parseBlocks(md).flatMap(runsOf).filter((r) => r.math).map((r) => r.math!.tex)).toEqual([
      String.raw`A \cdot \vec{x} = \vec{b}`,
      String.raw`\det(A) \neq 0`,
      'x_1 = 2',
      String.raw`F = m \cdot a`,
    ]);
  });

  it('also reads \\[ … \\] inside a line and does not swallow the text after an unclosed $$', () => {
    expect(parseBlocks(String.raw`Also \[x = 2\] fertig.`)[0]).toMatchObject({ type: 'paragraph' });
    expect(parseBlocks(String.raw`Also \[x = 2\] fertig.`).flatMap(runsOf).find((r) => r.math)?.math).toEqual({ tex: 'x = 2', display: true });
    expect(kinds('$$\nx = 1\n\nNoch ein Absatz\nUnd noch einer')).toEqual(['paragraph', 'paragraph', 'paragraph', 'paragraph']);
    expect(kinds('$$x$$ und Text danach')).toEqual(['paragraph']);
  });

  it('leaves ordinary text alone', () => {
    for (const s of [
      'Speichere die Datei als mein_projekt_final.txt ab.',
      'Siehe https://example.org/a_b?x=1 oder schreib an max_muster@example.org',
      'C:\\Users\\name\\Dokumente',
      'z.B. 3 - 5 Personen, u.a. Tom & Jerry',
      'Das kostet 20 € – also 5 % mehr.',
      'C++ und C# sind Sprachen.',
      'Die Matrix A ist 3 × 3 groß.',
      'snake_case und camelCase',
    ]) {
      expect(formulas(s), s).toEqual([]);
      expect(kinds(s), s).toEqual(['paragraph']);
    }
  });

  it('never writes a known TeX command as letters', () => {
    const corpus = [
      IPAD,
      String.raw`Berechne \frac{3}{4} + \frac{1}{8} und kürze.`,
      String.raw`**Ergebnis:** \boxed{x = 4}`,
      String.raw`- Dichte: \rho = \frac{m}{V}`,
      String.raw`> Merke: \sum_{k=1}^{n} k = \frac{n(n+1)}{2}`,
      String.raw`Wenn \(a > 0\), dann \sqrt{a} \in \mathbb{R}.`,
      String.raw`Reaktion: \ce{2H2 + O2 -> 2H2O}`,
      String.raw`a) \log_2 8 = 3   b) \ln e = 1`,
    ].join('\n\n');
    const leaked = [...plain(corpus).matchAll(/\\([A-Za-z]+)/g)].map((m) => m[1]).filter(isTexCommand);
    expect(leaked).toEqual([]);
  });
});

describe('signs like + and = sit in the middle, however high they were written', () => {
  const variant = (id: string, top: number, h: number): GlyphVariant => ({
    id,
    strokes: [{ points: [{ x: 0, y: top, p: 0.5, t: 0 }, { x: 0.6, y: top + h, p: 0.5, t: 1 }] }],
    minX: 0,
    maxX: 0.6,
    minY: top,
    maxY: top + h,
    createdAt: 0,
  });
  const x = (id: string) => variant(id, -1, 1);
  const profile: Profile = {
    id: 'p',
    name: 'Test',
    version: 1,
    createdAt: 0,
    updatedAt: 0,
    // one + written normally, one far too high in its box
    glyphs: { '+': [variant('a', -0.8, 0.6), variant('b', -1.5, 0.6)], x: [x('x1')], a: [x('a1')], o: [x('o1')] },
  };
  it('centres every + variant on the middle of the x-height when letters are evened out', () => {
    const g = new Glyphs(profile, makeRng(1), true);
    const centres = [0, 1, 2, 3].map(() => {
      const info = g.get('+')!;
      return (info.minY + info.maxY) / 2 + info.dy;
    });
    for (const c of centres) expect(c).toBeCloseTo(-0.5, 5);
    const raw = new Glyphs(profile, makeRng(1), false);
    expect(new Set([0, 1, 2, 3].map(() => raw.get('+')!.dy))).toEqual(new Set([0]));
  });
});
