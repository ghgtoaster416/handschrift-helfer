// PDF output (vector): paper background alone (for GoodNotes) or full pages with ink.
import { BlendMode, LineCapStyle, PDFDocument, PDFPage, rgb } from 'pdf-lib';
import type { PageStroke, RenderedDocument } from '../model';
import { paperDrawing, pageSize, type PaperSettings } from '../paper';
import { midpointQuads, outline } from '../pens';

function hex(c: string) {
  const n = parseInt(c.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

const f = (v: number) => v.toFixed(2);

function drawPaperOn(page: PDFPage, paper: PaperSettings, transparent = false) {
  const { w, h } = pageSize(paper);
  const d = paperDrawing(paper);
  if (transparent) return;
  page.drawRectangle({ x: 0, y: 0, width: w, height: h, color: hex(d.bg) });
  for (const l of d.lines)
    page.drawLine({ start: { x: l.x1, y: h - l.y1 }, end: { x: l.x2, y: h - l.y2 }, thickness: l.width, color: hex(l.color) });
  for (const dot of d.dots) page.drawCircle({ x: dot.x, y: h - dot.y, size: dot.r, color: hex(dot.color) });
}

function drawStrokeOn(page: PDFPage, s: PageStroke, h: number, onDark = false) {
  const color = rgb(s.color.r, s.color.g, s.color.b);
  if (s.pen === 'ballpoint' || s.pen === 'highlighter') {
    const q = midpointQuads(s.points);
    const d = `M ${f(q.start.x)} ${f(q.start.y)} ` + q.segs.map((g) => `Q ${f(g.c.x)} ${f(g.c.y)} ${f(g.e.x)} ${f(g.e.y)}`).join(' ');
    page.drawSvgPath(d, {
      x: 0,
      y: h,
      borderColor: color,
      borderWidth: s.width,
      borderLineCap: s.pen === 'highlighter' ? LineCapStyle.Butt : LineCapStyle.Round,
      borderOpacity: s.pen === 'highlighter' ? 0.5 : 1,
      blendMode: s.pen === 'highlighter' && !onDark ? BlendMode.Multiply : undefined,
    });
    return;
  }
  const poly = outline(s);
  if (poly.length < 3) return;
  const d = poly.map((p, i) => `${i ? 'L' : 'M'} ${f(p.x)} ${f(p.y)}`).join(' ') + ' Z';
  page.drawSvgPath(d, { x: 0, y: h, color });
}

/** One-page PDF with only the paper: the page background inside a .goodnotes file. */
export async function paperPdf(paper: PaperSettings): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const { w, h } = pageSize(paper);
  const page = doc.addPage([w, h]);
  drawPaperOn(page, paper);
  return doc.save({ useObjectStreams: false });
}

export async function documentPdf(rd: RenderedDocument, paper: PaperSettings, transparent = false): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(rd.title);
  doc.setCreator('Handschrift-Helfer');
  const { w, h } = pageSize(paper);
  for (const p of rd.pages) {
    const page = doc.addPage([w, h]);
    drawPaperOn(page, paper, transparent);
    const dark = paper.color === 'dark' && !transparent;
    for (const s of p.strokes) if (s.pen === 'highlighter') drawStrokeOn(page, s, h, dark);
    for (const s of p.strokes) if (s.pen !== 'highlighter') drawStrokeOn(page, s, h, dark);
  }
  return doc.save();
}
