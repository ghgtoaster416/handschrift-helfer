// Phase 0: writes test .goodnotes files (with the demo handwriting) for the import check
// on the iPad, plus PNG previews. Run: npm run phase0  -> files in ./phase0/
import { mkdirSync, writeFileSync } from 'node:fs';
import { writeGoodNotes } from '../src/core/export/goodnotes';
import { documentPdf, paperPdf } from '../src/core/export/pdf';
import { DEFAULT_WRITING, layoutText, type WritingSettings } from '../src/core/layout';
import { DEFAULT_PAPER, pageSize, type PaperSettings } from '../src/core/paper';
import { rasterize, toJpeg, toPng } from './raster';

const TEXT_1 = `# GoodNotes-Test 1

Hallo! Wenn du das hier als **echte Tinte** siehst, funktioniert der Import.

- Radiere ein Wort weg.
- Verschiebe eine Zeile mit dem Lasso.
- Ändere die Farbe einer Auswahl.

Umlaute: äöü ÄÖÜ ß – Zahlen 0123456789`;

const TEXT_2 = `# GoodNotes-Test 2 (mehrere Seiten)

${Array.from({ length: 34 }, (_, i) => `- Zeile ${i + 1}: Diese Seite prüft den Seitenumbruch.`).join('\n')}

Ende von Test 2.`;

const TEXT_3 = `# GoodNotes-Test 3 (A4)

Dieses Blatt hat das Format A4 statt des GoodNotes-Standardformats.

| Was | Erwartet |
|---|---|
| Papier | kariert, A4 |
| Tinte | dunkelblau |`;

async function make(name: string, text: string, paper: PaperSettings, w: WritingSettings) {
  const doc = layoutText(text, null, paper, w);
  const { w: pw, h: ph } = pageSize(paper);
  const thumb = toJpeg(rasterize(doc.pages[0], paper, 0.5));
  const gn = writeGoodNotes({
    title: doc.title,
    pageWidth: pw,
    pageHeight: ph,
    pages: doc.pages,
    backgroundPdf: await paperPdf(paper),
    thumbnailJpeg: thumb,
  });
  writeFileSync(`phase0/${name}.goodnotes`, gn);
  writeFileSync(`phase0/${name}.pdf`, await documentPdf(doc, paper));
  doc.pages.forEach((p, i) => writeFileSync(`phase0/${name}-seite${i + 1}.png`, toPng(rasterize(p, paper, 2))));
  console.log(`${name}: ${doc.pages.length} Seite(n), ${doc.pages.reduce((s, p) => s + p.strokes.length, 0)} Striche, ${gn.length} Bytes`);
}

mkdirSync('phase0', { recursive: true });
const w = { ...DEFAULT_WRITING, seed: 11 };
await make('1-test-standard', TEXT_1, { ...DEFAULT_PAPER }, w);
await make('2-test-mehrseitig', TEXT_2, { ...DEFAULT_PAPER, kind: 'ruled' }, { ...w, seed: 12 });
await make('3-test-a4', TEXT_3, { ...DEFAULT_PAPER, format: 'a4' }, { ...w, seed: 13 });
