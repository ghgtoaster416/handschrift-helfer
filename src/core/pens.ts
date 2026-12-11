// Pens, colours and stroke geometry (outline polygons for variable-width ink).
import type { PageStroke, PenKind, RGBA } from './model';

export const PEN_LABELS: Record<Exclude<PenKind, 'highlighter'>, string> = {
  fountain: 'Füller',
  ballpoint: 'Kugelschreiber',
  brush: 'Pinselstift',
};

/** GoodNotes-like default palette. */
export const INK_COLORS: { name: string; hex: string }[] = [
  { name: 'Schwarz', hex: '#1b1b1d' },
  { name: 'Dunkelblau', hex: '#12358c' },
  { name: 'Blau', hex: '#1f6fd6' },
  { name: 'Rot', hex: '#c62a2a' },
  { name: 'Grün', hex: '#1f7a3e' },
  { name: 'Lila', hex: '#6a2fb0' },
  { name: 'Weiß', hex: '#f5f5f2' },
];

/** ink that would vanish on dark paper */
export const isDarkInk = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 110;
};

export const HIGHLIGHT_COLORS: { name: string; hex: string }[] = [
  { name: 'Gelb', hex: '#ffe45c' },
  { name: 'Grün', hex: '#9be37a' },
  { name: 'Rosa', hex: '#ff9fcf' },
  { name: 'Blau', hex: '#8fd3ff' },
  { name: 'Orange', hex: '#ffbf66' },
];

export const PEN_WIDTHS = [
  { label: 'Fein', value: 0.6 },
  { label: 'Mittel', value: 0.85 },
  { label: 'Dick', value: 1.2 },
];

export function hexToRgba(hex: string, a = 1): RGBA {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255, a };
}

export function rgbaToCss(c: RGBA, alphaMul = 1): string {
  return `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${c.a * alphaMul})`;
}

/** Width at a point for a given pen, from pressure (0..1) and the nominal width. */
export function widthFor(pen: PenKind, nominal: number, pressure: number, speed: number): number {
  switch (pen) {
    case 'fountain':
      // pressure-sensitive, slightly thinner when fast
      return nominal * (0.45 + 1.0 * pressure) * (1 - Math.min(0.25, speed * 0.04));
    case 'brush':
      return nominal * (0.25 + 2.2 * pressure * pressure);
    default:
      return nominal;
  }
}

type P = { x: number; y: number };

/**
 * The drawn path: quadratic Béziers through the midpoints of consecutive samples
 * (start, then control = sample i, end = midpoint(i, i+1)). This is how GoodNotes
 * stores ink, so preview, PDF and .goodnotes share one curve.
 */
export function midpointQuads(pts: P[]): { start: P; segs: { c: P; e: P }[] } {
  if (pts.length === 0) return { start: { x: 0, y: 0 }, segs: [] };
  const start = pts[0];
  const segs: { c: P; e: P }[] = [];
  if (pts.length === 1) return { start, segs: [{ c: start, e: { x: start.x + 0.01, y: start.y + 0.01 } }] };
  if (pts.length === 2) return { start, segs: [{ c: mid(pts[0], pts[1]), e: pts[1] }] };
  for (let i = 1; i < pts.length - 1; i++) segs.push({ c: pts[i], e: mid(pts[i], pts[i + 1]) });
  const last = pts[pts.length - 1];
  segs.push({ c: last, e: last });
  return { start, segs };
}

function mid(a: P, b: P): P {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Flattens the midpoint-quad curve into a dense polyline (with interpolated widths). */
export function flatten(stroke: PageStroke, step = 0.6): { x: number; y: number; w: number }[] {
  const pts = stroke.points;
  if (pts.length < 2) return pts.slice();
  const q = midpointQuads(pts);
  const out: { x: number; y: number; w: number }[] = [{ ...pts[0] }];
  let prev = q.start;
  q.segs.forEach((s, i) => {
    const w0 = pts[i].w;
    const w1 = pts[Math.min(i + 1, pts.length - 1)].w;
    const len = Math.hypot(s.c.x - prev.x, s.c.y - prev.y) + Math.hypot(s.e.x - s.c.x, s.e.y - s.c.y);
    const n = Math.max(1, Math.ceil(len / step));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const a = (1 - t) * (1 - t);
      const b = 2 * (1 - t) * t;
      const c = t * t;
      out.push({
        x: a * prev.x + b * s.c.x + c * s.e.x,
        y: a * prev.y + b * s.c.y + c * s.e.y,
        w: w0 + (w1 - w0) * t,
      });
    }
    prev = s.e;
  });
  return out;
}

/** Outline polygon of a variable-width stroke (round-ish caps). */
export function outline(stroke: PageStroke): P[] {
  const pts = flatten(stroke);
  if (pts.length === 0) return [];
  if (pts.length === 1) return circle(pts[0].x, pts[0].y, pts[0].w / 2);
  const left: P[] = [];
  const right: P[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const r = pts[i].w / 2;
    left.push({ x: pts[i].x - dy * r, y: pts[i].y + dx * r });
    right.push({ x: pts[i].x + dy * r, y: pts[i].y - dx * r });
  }
  const end = pts[pts.length - 1];
  const start = pts[0];
  const capEnd = arc(end, end.w / 2, left[left.length - 1], right[right.length - 1]);
  const capStart = arc(start, start.w / 2, right[0], left[0]);
  return [...left, ...capEnd, ...right.reverse(), ...capStart];
}

function arc(c: P, r: number, from: P, to: P): P[] {
  const a0 = Math.atan2(from.y - c.y, from.x - c.x);
  let a1 = Math.atan2(to.y - c.y, to.x - c.x);
  // go the "outside" way: always clockwise by pi
  if (a1 > a0) a1 -= 2 * Math.PI;
  const out: P[] = [];
  const n = 6;
  for (let i = 1; i < n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r });
  }
  return out;
}

function circle(x: number, y: number, r: number): P[] {
  return Array.from({ length: 10 }, (_, i) => ({
    x: x + Math.cos((i / 10) * 2 * Math.PI) * r,
    y: y + Math.sin((i / 10) * 2 * Math.PI) * r,
  }));
}
