// Builds src/core/demo-font.json from the single-stroke "EMS Readability" SVG font
// (SIL Open Font License, shipped in the hersheytext package). The demo font only exists
// so the app can be tried and tested before anyone has written their own glyphs.
import { readFileSync, writeFileSync } from 'node:fs';

const svg = readFileSync('node_modules/hersheytext/svg_fonts/EMSReadability.svg', 'utf8');
const XH = 470; // measured x-height of the font ('x' is ~475 units) -> 1 glyph unit
const BASE = 15; // the font's glyphs sit ~15 units above y=0

const decode = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');

const out: Record<string, { adv: number; strokes: number[][] }> = {};
for (const m of svg.matchAll(/<glyph\s+unicode="([^"]*)"[^>]*?horiz-adv-x="([\d.]+)"(?:[^>]*?\sd="([^"]*)")?/g)) {
  const ch = decode(m[1]);
  if ([...ch].length !== 1) continue;
  const strokes: number[][] = [];
  let cur: number[] | null = null;
  let px = 0;
  let py = 0;
  const toks = (m[3] ?? '').match(/[A-Za-z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? [];
  let cmd = '';
  for (let i = 0; i < toks.length; ) {
    if (/^[A-Za-z]$/.test(toks[i])) cmd = toks[i++];
    const num = () => parseFloat(toks[i++]);
    const push = (x: number, y: number) => {
      cur!.push(+(x / XH).toFixed(3), +(-(y - BASE) / XH).toFixed(3));
      px = x;
      py = y;
    };
    if (cmd === 'M') {
      cur = [];
      strokes.push(cur);
      push(num(), num());
      cmd = 'L';
    } else if (cmd === 'L') {
      push(num(), num());
    } else if (cmd === 'C') {
      const [x1, y1, x2, y2, x, y] = [num(), num(), num(), num(), num(), num()];
      const [x0, y0] = [px, py];
      for (let k = 1; k <= 6; k++) {
        const t = k / 6;
        const a = (1 - t) ** 3, b = 3 * (1 - t) ** 2 * t, c = 3 * (1 - t) * t * t, d = t ** 3;
        push(a * x0 + b * x1 + c * x2 + d * x, a * y0 + b * y1 + c * y2 + d * y);
      }
    } else i++;
  }
  out[ch] = { adv: +(parseFloat(m[2]) / XH).toFixed(3), strokes: strokes.filter((s) => s.length >= 2) };
}
writeFileSync('src/core/demo-font.json', JSON.stringify(out));
console.log(`demo font: ${Object.keys(out).length} glyphs`);
