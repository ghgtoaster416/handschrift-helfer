// Renders sample answers (maths, tables, mind map) to PNG for a quick look:
// npx vite-node tools/preview-sample.ts <out-dir> [paper-kind] [align]
// TEXT_FILE=some.md renders that text instead of the built-in samples.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { DEFAULT_WRITING, layoutText, type LetterAlign } from '../src/core/layout';
import { DEFAULT_PAPER, type PaperKind } from '../src/core/paper';
import { rasterize, toPng, type Raster } from './raster';

/** CROP="x,y,w,h" (pt) and SCALE=4 for a close look at one part of each page */
function crop(r: Raster, scale: number): Raster {
  const c = process.env.CROP?.split(',').map(Number);
  if (!c) return r;
  const [x, y, w, h] = c.map((v) => Math.round(v * scale));
  const data = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) data.set(r.data.subarray(((y + j) * r.w + x) * 4, ((y + j) * r.w + x + w) * 4), j * w * 4);
  return { w, h, data };
}

const out = process.argv[2] ?? 'preview';
const kind = (process.argv[3] ?? 'squared') as PaperKind;
const align = (process.argv[4] ?? 'center') as LetterAlign;

const SAMPLES: Record<string, string> = {
  mathe: `## Lineares Gleichungssystem

Löse das System mit dem Additionsverfahren:

$$
\\begin{cases}
2x + 3y = 12 \\\\
x - y = 1
\\end{cases}
$$

Aus (II) folgt $x = 1 + y$. Einsetzen in (I):

$$
\\begin{aligned}
2(1 + y) + 3y &= 12 \\\\
5y &= 10 \\\\
y &= 2
\\end{aligned}
$$

Die Lösung ist $\\frac{1}{2} + \\sqrt{x^2 + 1}$ und $L = \\{(3; 2)\\}$.

$$x_{1,2} = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$

$$\\int_0^1 x^2 \\, dx = \\frac{1}{3} \\qquad \\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}$$

$$\\lim_{x \\to \\infty} \\left(1 + \\frac{1}{x}\\right)^x = e$$

Matrix: $A = \\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}$, Vektor $\\vec{v}$, Winkel $\\alpha \\geq 30°$.

Chemie: $\\ce{2H2 + O2 -> 2H2O}$ und H₂SO₄, x² + y² = r².
`,
  tabelle: `## Vergleich

| Merkmal | Tier | Pflanze |
|:---|:---:|---:|
| Zellwand | nein | ja |
| Chloroplasten | nein | ja, für die Fotosynthese |
| Vakuole | klein | groß |

| $x$ | $-2$ | $-1$ | $0$ | $1$ | $2$ |
|---|---|---|---|---|---|
| $f(x)$ | 4 | 1 | 0 | 1 | 4 |
`,
  mindmap: `# Zelle

\`\`\`mindmap
Die Zelle
  Zellkern
    DNA
    Kernhülle
  Mitochondrien
    Zellatmung
    ATP
  Zellmembran
    Stofftransport
  Ribosomen
    Proteinbiosynthese
  Chloroplasten (nur Pflanzen)
    Fotosynthese
\`\`\`

Danach geht der Text normal weiter.
`,
};

mkdirSync(out, { recursive: true });
const own = process.env.TEXT_FILE;
for (const [name, text] of Object.entries(own ? { text: readFileSync(own, 'utf8') } : SAMPLES)) {
  const paper = { ...DEFAULT_PAPER, kind };
  const doc = layoutText(text, null, paper, { ...DEFAULT_WRITING, align, seed: 3 });
  const scale = Number(process.env.SCALE ?? 2);
  doc.pages.forEach((p, i) => writeFileSync(`${out}/${name}-${kind}-${align}-${i + 1}.png`, toPng(crop(rasterize(p, paper, scale), scale))));
  console.log(name, doc.pages.length, 'pages, missing:', doc.missing.join(' '));
}
