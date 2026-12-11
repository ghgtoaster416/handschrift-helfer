// Test files for paper colours in GoodNotes: npx vite-node tools/make-paper-test.ts -> phase0/
import { mkdirSync, writeFileSync } from 'node:fs';
import { writeGoodNotes } from '../src/core/export/goodnotes';
import { paperPdf } from '../src/core/export/pdf';
import { DEFAULT_WRITING, layoutText } from '../src/core/layout';
import { DEFAULT_PAPER, pageSize, type PaperSettings } from '../src/core/paper';
import { rasterize, toJpeg } from './raster';

async function make(name: string, label: string, paper: PaperSettings, color: string, nameOverride?: string) {
  const doc = layoutText(`# Papier-Test: ${label}\n\nIst dieses Blatt in GoodNotes **${label}**?`, null, paper, { ...DEFAULT_WRITING, color, seed: 5 });
  const { w, h } = pageSize(paper);
  const gn = writeGoodNotes({
    title: `Papier-Test ${label}`,
    pageWidth: w,
    pageHeight: h,
    pages: doc.pages,
    backgroundPdf: await paperPdf(paper),
    thumbnailJpeg: toJpeg(rasterize(doc.pages[0], paper, 0.5)),
    paperColor: paper.color === 'dark' ? 'Dark' : paper.color === 'yellow' ? 'Yellow' : 'White',
    paperNameOverride: nameOverride,
  });
  writeFileSync(`phase0/${name}.goodnotes`, gn);
  console.log(name, gn.length);
}

mkdirSync('phase0', { recursive: true });
await make('4-papier-schwarz', 'schwarz', { ...DEFAULT_PAPER, color: 'dark' }, '#f5f5f2');
await make('5-papier-schwarz-B', 'schwarz (B)', { ...DEFAULT_PAPER, color: 'dark' }, '#f5f5f2', 'CC365888-75C9-5DBF-B1D4-A7E8E0AD3B7F_standard_1_2 - Black');
await make('6-papier-gelb', 'gelb', { ...DEFAULT_PAPER, color: 'yellow' }, '#12358c');
