import { describe, expect, it } from 'vitest';
import { DEFAULT_WRITING, layoutText } from '../src/core/layout';
import type { Profile } from '../src/core/model';
import { DEFAULT_PAPER } from '../src/core/paper';
import { countAiFormatting, parseBlocks, stripAiFormatting, texToRuns } from '../src/core/text/parse';

const CLAUDE_ANSWER = `## Lernzettel: Französische Revolution 🇫🇷

- **1789:** Beginn der Französischen Revolution.
- **Gründe:** Armut, Hunger und ungerechte Verteilung von Reichtum.
- **Stände:** Adel und Kirche hatten viele Vorteile, das Volk musste hohe Steuern zahlen.

Die Fläche ist $A = \\frac{1}{2} g \\cdot h$ und $x^2 + y_1$.

| Begriff | Bedeutung |
|---|---|
| Adel | Zweiter Stand |
| Klerus | Erster Stand |
`;

describe('parser', () => {
  const blocks = parseBlocks(CLAUDE_ANSWER);
  it('recognises headings, lists, paragraphs and tables', () => {
    expect(blocks.map((b) => b.type)).toEqual(['heading', 'blank', 'item', 'item', 'item', 'blank', 'paragraph', 'blank', 'table']);
  });
  it('removes emojis and keeps bold runs', () => {
    const h = blocks[0];
    expect(h.type === 'heading' && h.runs.map((r) => r.text).join('')).toBe('Lernzettel: Französische Revolution');
    const item = blocks[2];
    expect(item.type === 'item' && item.runs[0]).toEqual({ text: '1789:', bold: true });
  });
  it('turns TeX into linear runs with scripts', () => {
    expect(texToRuns('x^2 + y_1').map((r) => [r.text, r.script])).toEqual([
      ['x', undefined],
      ['2', 1],
      [' + y', undefined],
      ['1', -1],
    ]);
    expect(texToRuns('\\frac{1}{2} g \\cdot h').map((r) => r.text).join('')).toBe('1/2 g · h');
    expect(texToRuns('\\ce{2H2 + O2 -> 2H2O}').map((r) => r.text).join('')).toBe('2H2 + O2 → 2H2O');
  });
  it('counts and strips AI formatting', () => {
    expect(countAiFormatting(CLAUDE_ANSWER)).toBeGreaterThan(3);
    const plain = stripAiFormatting(CLAUDE_ANSWER);
    expect(plain).not.toContain('**');
    expect(plain).not.toContain('##');
    expect(plain).not.toContain('🇫🇷');
  });
});

describe('layout', () => {
  const w = { ...DEFAULT_WRITING, seed: 7 };
  it('writes Claude answers onto pages with the demo font', () => {
    const doc = layoutText(CLAUDE_ANSWER, null, DEFAULT_PAPER, w);
    expect(doc.title).toBe('Lernzettel: Französische Revolution');
    expect(doc.pages).toHaveLength(1);
    const s = doc.pages[0].strokes;
    expect(s.length).toBeGreaterThan(200);
    expect(s.some((x) => x.pen === 'highlighter')).toBe(true);
    // everything stays on the page
    for (const st of s) for (const p of st.points) {
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(455.04);
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(588.45);
    }
  });
  it('is deterministic for a seed and varies with another seed', () => {
    const a = layoutText('Hallo Welt', null, DEFAULT_PAPER, w);
    const b = layoutText('Hallo Welt', null, DEFAULT_PAPER, w);
    const c = layoutText('Hallo Welt', null, DEFAULT_PAPER, { ...w, seed: 8 });
    expect(b).toEqual(a);
    expect(c).not.toEqual(a);
  });
  it('breaks long text onto more pages', () => {
    const long = Array.from({ length: 120 }, (_, i) => `Zeile ${i} mit etwas Text zum Umbrechen.`).join('\n');
    expect(layoutText(long, null, DEFAULT_PAPER, w).pages.length).toBeGreaterThan(2);
  });
  it('reports characters missing from a profile', () => {
    const profile: Profile = { id: 'p', name: 'Test', version: 1, createdAt: 0, updatedAt: 0, glyphs: {} };
    const doc = layoutText('ab', profile, DEFAULT_PAPER, w);
    expect(doc.missing.sort()).toEqual(['a', 'b']);
  });
});
