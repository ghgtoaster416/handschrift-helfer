// Browser-side export: canvas rendering, .goodnotes/PDF/PNG files, share sheet or download.
import { writeGoodNotes } from '../core/export/goodnotes';
import { documentPdf, paperPdf } from '../core/export/pdf';
import type { RenderedDocument, RenderedPage } from '../core/model';
import { PAPER_COLORS, pageSize, type PaperSettings } from '../core/paper';
import { drawPage } from '../core/render';

export function renderToCanvas(page: RenderedPage, paper: PaperSettings, scale: number, transparent = false): HTMLCanvasElement {
  const { w, h } = pageSize(paper);
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  const ctx = c.getContext('2d')!;
  ctx.scale(scale, scale);
  drawPage(ctx, page, paper, transparent);
  return c;
}

const toBlob = (c: HTMLCanvasElement, type: string, q?: number) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Bild konnte nicht erstellt werden'))), type, q));

export async function buildGoodNotes(doc: RenderedDocument, paper: PaperSettings): Promise<Blob> {
  const { w, h } = pageSize(paper);
  const thumb = new Uint8Array(await (await toBlob(renderToCanvas(doc.pages[0], paper, 0.6), 'image/jpeg', 0.8)).arrayBuffer());
  const bytes = writeGoodNotes({
    title: doc.title,
    pageWidth: w,
    pageHeight: h,
    pages: doc.pages,
    backgroundPdf: await paperPdf(paper),
    thumbnailJpeg: thumb,
    paperColor: PAPER_COLORS[paper.color].goodnotes,
  });
  return new Blob([bytes as BlobPart], { type: 'application/octet-stream' });
}

export async function buildPdf(doc: RenderedDocument, paper: PaperSettings): Promise<Blob> {
  return new Blob([(await documentPdf(doc, paper)) as BlobPart], { type: 'application/pdf' });
}

export async function buildPngs(doc: RenderedDocument, paper: PaperSettings, transparent: boolean): Promise<Blob[]> {
  const out: Blob[] = [];
  for (const p of doc.pages) out.push(await toBlob(renderToCanvas(p, paper, 3, transparent), 'image/png'));
  return out;
}
