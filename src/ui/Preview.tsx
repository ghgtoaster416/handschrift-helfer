// Live preview: every page drawn on a canvas, stacked.
import { useEffect, useRef, useState } from 'react';
import type { RenderedDocument, RenderedPage } from '../core/model';
import { pageSize, type PaperSettings } from '../core/paper';
import { drawPage } from '../core/render';

function PageCanvas({ page, paper, width }: { page: RenderedPage; paper: PaperSettings; width: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { w, h } = pageSize(paper);
  const cssW = width;
  const cssH = (width * h) / w;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    c.width = Math.round(cssW * dpr);
    c.height = Math.round(cssH * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform((cssW * dpr) / w, 0, 0, (cssW * dpr) / w, 0, 0);
    drawPage(ctx, page, paper);
  }, [page, paper, cssW, cssH, w]);
  return <canvas ref={ref} className="page" style={{ width: cssW, height: cssH }} />;
}

export function Preview({ doc, paper, busy }: { doc: RenderedDocument | null; paper: PaperSettings; busy: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(500);
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(200, el.clientWidth - 24)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const pages = doc?.pages ?? [{ strokes: [] }];
  return (
    <div className={`preview card ${zoom ? 'zoom' : ''}`} ref={wrap}>
      <div className="preview-head">
        <span>{busy ? <><span className="busy-dot" />Schreibe …</> : `${pages.length} Seite${pages.length === 1 ? '' : 'n'}`}</span>
        <button className="ghost small" onClick={() => setZoom(!zoom)}>{zoom ? '⤡ Klein' : '⤢ Groß'}</button>
      </div>
      <div className="pages">
        {pages.map((p, i) => (
          <div key={i} className="page-wrap">
            <PageCanvas page={p} paper={paper} width={width} />
            <div className="page-no">Seite {i + 1}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
