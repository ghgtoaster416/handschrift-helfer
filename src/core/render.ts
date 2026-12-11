// Draws a page onto any Canvas2D-compatible context (browser canvas or OffscreenCanvas).
import type { PageStroke, RenderedPage } from './model';
import { paperDrawing, type PaperSettings } from './paper';
import { midpointQuads, outline, rgbaToCss } from './pens';

type Ctx = Pick<
  CanvasRenderingContext2D,
  | 'save' | 'restore' | 'fillRect' | 'beginPath' | 'moveTo' | 'lineTo' | 'quadraticCurveTo' | 'stroke' | 'fill'
  | 'arc' | 'closePath' | 'scale' | 'clearRect'
> & {
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  globalCompositeOperation: GlobalCompositeOperation;
};

export function drawPaper(ctx: Ctx, paper: PaperSettings, transparent = false) {
  const d = paperDrawing(paper);
  if (!transparent) {
    ctx.fillStyle = d.bg;
    ctx.fillRect(0, 0, 1e5, 1e5);
    for (const l of d.lines) {
      ctx.strokeStyle = l.color;
      ctx.lineWidth = l.width;
      ctx.beginPath();
      ctx.moveTo(l.x1, l.y1);
      ctx.lineTo(l.x2, l.y2);
      ctx.stroke();
    }
    for (const dot of d.dots) {
      ctx.fillStyle = dot.color;
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, dot.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export function drawStroke(ctx: Ctx, s: PageStroke, onDark = false) {
  if (s.points.length === 0) return;
  if (s.pen === 'ballpoint' || s.pen === 'highlighter') {
    ctx.save();
    // multiply would make the marker vanish on dark paper
    if (s.pen === 'highlighter' && !onDark) ctx.globalCompositeOperation = 'multiply';
    ctx.strokeStyle = rgbaToCss(s.color, s.pen === 'highlighter' ? 0.55 : 1);
    ctx.lineWidth = s.width;
    ctx.lineCap = s.pen === 'highlighter' ? 'butt' : 'round';
    ctx.lineJoin = 'round';
    const q = midpointQuads(s.points);
    ctx.beginPath();
    ctx.moveTo(q.start.x, q.start.y);
    for (const seg of q.segs) ctx.quadraticCurveTo(seg.c.x, seg.c.y, seg.e.x, seg.e.y);
    ctx.stroke();
    ctx.restore();
    return;
  }
  const poly = outline(s);
  ctx.fillStyle = rgbaToCss(s.color);
  ctx.beginPath();
  poly.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.fill();
}

/** Highlighter first so ink sits on top, like on paper. */
export function drawPage(ctx: Ctx, page: RenderedPage, paper: PaperSettings, transparent = false) {
  drawPaper(ctx, paper, transparent);
  const dark = paper.color === 'dark' && !transparent;
  for (const s of page.strokes) if (s.pen === 'highlighter') drawStroke(ctx, s, dark);
  for (const s of page.strokes) if (s.pen !== 'highlighter') drawStroke(ctx, s, dark);
}
