// Writes public/icon-180.png and public/icon-512.png (home-screen icons) from the same
// drawing as public/icon.svg. Run once: npx vite-node tools/make-icons.ts
import { writeFileSync } from 'node:fs';
import { toPng, type Raster } from './raster';

// the scribble from icon.svg: M118 330 followed by relative cubic segments
const REL = [
  [40, -6, 62, -58, 78, -104], [12, -34, 30, -64, 52, -64], [20, 0, 18, 34, 4, 76], [-14, 42, -28, 92, -10, 96],
  [24, 6, 50, -60, 74, -96], [14, -20, 30, -22, 30, 2], [0, 30, -28, 84, -4, 88], [18, 3, 36, -20, 54, -44],
];

function scribble(): [number, number][] {
  const pts: [number, number][] = [[118, 330]];
  let [x, y] = [118, 330];
  for (const [c1x, c1y, c2x, c2y, ex, ey] of REL) {
    for (let i = 1; i <= 24; i++) {
      const t = i / 24, u = 1 - t;
      pts.push([
        u * u * u * x + 3 * u * u * t * (x + c1x) + 3 * u * t * t * (x + c2x) + t * t * t * (x + ex),
        u * u * u * y + 3 * u * u * t * (y + c1y) + 3 * u * t * t * (y + c2y) + t * t * t * (y + ey),
      ]);
    }
    x += ex;
    y += ey;
  }
  return pts;
}

function distToPolyline(px: number, py: number, pts: [number, number][]) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(px - ax - t * dx, py - ay - t * dy));
  }
  return best;
}

function icon(size: number): Raster {
  const s = size / 512;
  const data = new Uint8Array(size * size * 4);
  const line = scribble();
  const under: [number, number][] = [[110, 392], [402, 392]];
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const x = (i + 0.5) / s, y = (j + 0.5) / s;
      let rgb = [0x12, 0x35, 0x8c];
      const cover = (d: number, halfW: number) => Math.max(0, Math.min(1, (halfW - d) * s + 0.5));
      const yl = cover(distToPolyline(x, y, under), 11);
      rgb = rgb.map((c, k) => c + ([0xff, 0xe4, 0x5c][k] - c) * yl);
      const wl = cover(distToPolyline(x, y, line), 13);
      rgb = rgb.map((c) => c + (255 - c) * wl);
      data.set([...rgb.map(Math.round), 255], (j * size + i) * 4);
    }
  return { w: size, h: size, data };
}

for (const size of [180, 512]) writeFileSync(`public/icon-${size}.png`, toPng(icon(size)));
console.log('icons written');
