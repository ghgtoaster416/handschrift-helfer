// Ten boxes with school-style guide lines. Writes with the Apple Pencil (pressure, timing),
// ignores the palm when "pen only" is on. Strokes are stored in glyph space right away.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { GlyphStroke, GlyphVariant, InkPoint } from '../core/model';
import { GUIDES, toBoxSpace, toGlyphSpace } from './normalize';

interface Props {
  initial: GlyphVariant[];
  count: number;
  penOnly: boolean;
  onChange: (boxes: GlyphStroke[][]) => void;
  /** a pen was seen: the parent may switch to pen-only */
  onPenSeen?: () => void;
}

const GAP = 10;

export function WritingPad({ initial, count, penOnly, onChange, onPenSeen }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 600, cols: 5, box: { width: 110, height: 130 } });
  const boxes = useRef<GlyphStroke[][]>([]);
  const active = useRef<{ box: number; stroke: GlyphStroke; t0: number; pointerId: number } | null>(null);
  /** undo stack: a written stroke, or boxes that were cleared (with their strokes) */
  const history = useRef<({ stroke: number } | { cleared: { box: number; strokes: GlyphStroke[] }[] })[]>([]);
  /** box whose delete button was tapped once ("armed"); a second tap deletes it */
  const [armed, setArmed] = useState<number | null>(null);
  const [, force] = useState(0);

  // load saved variants once; the parent remounts the pad (key) for each character
  useEffect(() => {
    boxes.current = Array.from({ length: count }, (_, i) => (initial[i] ? initial[i].strokes.map((s) => ({ points: [...s.points] })) : []));
    history.current = [];
    onChange(boxes.current);
    force((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // responsive grid
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      const cols = w > 900 ? 5 : w > 560 ? 4 : 3;
      const bw = Math.floor((w - GAP * (cols - 1)) / cols);
      setSize({ w, cols, box: { width: bw, height: Math.round(bw * 1.12) } });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const rows = Math.ceil(count / size.cols);
  const H = rows * size.box.height + (rows - 1) * GAP;

  const boxOrigin = useCallback(
    (i: number) => ({ x: (i % size.cols) * (size.box.width + GAP), y: Math.floor(i / size.cols) * (size.box.height + GAP) }),
    [size],
  );

  const draw = useCallback(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(size.w * dpr) || c.height !== Math.round(H * dpr)) {
      c.width = Math.round(size.w * dpr);
      c.height = Math.round(H * dpr);
    }
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, H);
    // colours of the current theme (styles.css)
    const css = getComputedStyle(c);
    const col = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
    const C = {
      empty: col('--pad-empty', '#fbfcfe'), filled: col('--pad-filled', '#ffffff'), armed: col('--pad-armed', '#fff1f1'),
      edge: col('--pad-edge', '#d5dde8'), edgeFilled: col('--pad-edge-filled', '#9fb7d6'), armedEdge: col('--pad-armed-edge', '#d64545'),
      guide: col('--pad-guide', '#e3e8ef'), mid: col('--pad-mid', '#c9d4e2'), base: col('--pad-base', '#8aa3c2'),
      num: col('--pad-num', '#b4c0cf'), ink: col('--pad-ink', '#12358c'),
    };
    const { width: bw, height: bh } = size.box;
    for (let i = 0; i < count; i++) {
      const o = boxOrigin(i);
      const filled = boxes.current[i]?.length > 0;
      const isArmed = armed === i;
      ctx.fillStyle = isArmed ? C.armed : filled ? C.filled : C.empty;
      ctx.strokeStyle = isArmed ? C.armedEdge : filled ? C.edgeFilled : C.edge;
      ctx.lineWidth = isArmed ? 2 : 1;
      roundRect(ctx, o.x + 0.5, o.y + 0.5, bw - 1, bh - 1, 10);
      ctx.fill();
      ctx.stroke();
      const line = (f: number, color: string, dash: number[] = []) => {
        ctx.save();
        ctx.setLineDash(dash);
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.moveTo(o.x + 6, o.y + f * bh);
        ctx.lineTo(o.x + bw - 6, o.y + f * bh);
        ctx.stroke();
        ctx.restore();
      };
      line(GUIDES.cap, C.guide);
      line(GUIDES.mid, C.mid, [4, 4]);
      line(GUIDES.base, C.base);
      line(GUIDES.desc, C.guide);
      ctx.fillStyle = C.num;
      ctx.font = '11px system-ui';
      ctx.fillText(String(i + 1), o.x + 8, o.y + 15);
      // ink
      ctx.strokeStyle = C.ink;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const s of boxes.current[i] ?? []) {
        for (let k = 1; k < s.points.length; k++) {
          const a = toBoxSpace(s.points[k - 1], size.box);
          const b = toBoxSpace(s.points[k], size.box);
          ctx.lineWidth = 1.4 + 2.6 * s.points[k].p;
          ctx.beginPath();
          ctx.moveTo(o.x + a.x, o.y + a.y);
          ctx.lineTo(o.x + b.x, o.y + b.y);
          ctx.stroke();
        }
        if (s.points.length === 1) {
          const a = toBoxSpace(s.points[0], size.box);
          ctx.beginPath();
          ctx.arc(o.x + a.x, o.y + a.y, 1.6, 0, Math.PI * 2);
          ctx.fillStyle = C.ink;
          ctx.fill();
        }
      }
    }
  }, [size, H, count, boxOrigin, armed]);

  useEffect(draw);

  const local = (e: PointerEvent | React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const boxAt = (x: number, y: number) => {
    for (let i = 0; i < count; i++) {
      const o = boxOrigin(i);
      if (x >= o.x && x <= o.x + size.box.width && y >= o.y && y <= o.y + size.box.height) return i;
    }
    return -1;
  };

  const pointFrom = (e: PointerEvent, box: number, t0: number): InkPoint => {
    const o = boxOrigin(box);
    const p = local(e);
    const pressure = e.pointerType === 'pen' ? e.pressure || 0.5 : 0.5;
    return toGlyphSpace({ x: p.x - o.x, y: p.y - o.y, p: pressure, t: e.timeStamp - t0 }, size.box);
  };

  const onDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'pen') onPenSeen?.();
    if (penOnly && e.pointerType === 'touch') return;
    const p = local(e);
    const box = boxAt(p.x, p.y);
    if (box < 0) return;
    e.preventDefault();
    if (armed !== null) setArmed(null);
    try {
      (e.target as Element).setPointerCapture(e.pointerId);
    } catch {
      /* pointer already gone */
    }
    const t0 = e.timeStamp;
    const stroke: GlyphStroke = { points: [pointFrom(e.nativeEvent, box, t0)] };
    boxes.current[box].push(stroke);
    active.current = { box, stroke, t0, pointerId: e.pointerId };
    draw();
  };

  const onMove = (e: React.PointerEvent) => {
    const a = active.current;
    if (!a || e.pointerId !== a.pointerId) return;
    const evs = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
    for (const ev of evs.length ? evs : [e.nativeEvent]) a.stroke.points.push(pointFrom(ev, a.box, a.t0));
    draw();
  };

  const onUp = (e: React.PointerEvent) => {
    const a = active.current;
    if (!a || e.pointerId !== a.pointerId) return;
    active.current = null;
    history.current.push({ stroke: a.box });
    onChange(boxes.current);
    draw();
    force((n) => n + 1);
  };

  const clearBoxes = (list: number[]) => {
    const cleared = list.filter((b) => boxes.current[b].length).map((b) => ({ box: b, strokes: boxes.current[b] }));
    if (!cleared.length) return;
    for (const c of cleared) boxes.current[c.box] = [];
    history.current.push({ cleared });
    setArmed(null);
    onChange(boxes.current);
    force((n) => n + 1);
  };

  const undo = () => {
    const h = history.current.pop();
    if (!h) return;
    if ('stroke' in h) boxes.current[h.stroke].pop();
    else for (const c of h.cleared) boxes.current[c.box] = c.strokes;
    setArmed(null);
    onChange(boxes.current);
    draw();
    force((n) => n + 1);
  };

  return (
    <div ref={wrap} className="pad-wrap">
      {Array.from({ length: count }, (_, i) => i)
        .filter((i) => boxes.current[i]?.length)
        .map((i) => {
          const o = boxOrigin(i);
          const isArmed = armed === i;
          return (
            <button
              key={i}
              className={`box-del ${isArmed ? 'armed' : ''}`}
              style={{ left: o.x + size.box.width - (isArmed ? 96 : 40), top: o.y + 6 }}
              title={isArmed ? 'Dieses Kästchen löschen' : 'Kästchen auswählen'}
              onClick={() => (isArmed ? clearBoxes([i]) : setArmed(i))}
            >
              {isArmed ? '🗑 Löschen' : '✕'}
            </button>
          );
        })}
      <canvas
        ref={canvas}
        className="pad"
        style={{ width: size.w, height: H }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      />
      <div className="pad-actions">
        <button onClick={undo} disabled={!history.current.length}>
          ↶ Rückgängig
        </button>
        <button onClick={() => clearBoxes(boxes.current.map((_, i) => i))} disabled={!boxes.current.some((b) => b.length)}>
          Alle Kästchen leeren
        </button>
        {armed !== null ? (
          <span className="muted small pad-hint">Nochmal auf „Löschen“ tippen – oder einfach weiterschreiben, dann bleibt es.</span>
        ) : (
          <span className="muted small pad-hint">Ein Kästchen löschen: oben rechts auf ✕ tippen.</span>
        )}
      </div>
    </div>
  );
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
