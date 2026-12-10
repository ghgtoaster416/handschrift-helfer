// Tiny software rasterizer for Node (no canvas): page previews as PNG and the
// thumbnail.jpg inside .goodnotes files written by the test tools.
import { deflateSync } from 'node:zlib';
import jpeg from 'jpeg-js';
import type { RenderedPage } from '../src/core/model';
import { paperDrawing, pageSize, type PaperSettings } from '../src/core/paper';
import { flatten } from '../src/core/pens';

export interface Raster {
  w: number;
  h: number;
  data: Uint8Array; // RGBA
}

function hex(c: string): [number, number, number] {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rasterize(page: RenderedPage, paper: PaperSettings, scale: number): Raster {
  const { w: pw, h: ph } = pageSize(paper);
  const w = Math.round(pw * scale);
  const h = Math.round(ph * scale);
  const data = new Uint8Array(w * h * 4);
  const d = paperDrawing(paper);
  const [br, bg, bb] = hex(d.bg);
  for (let i = 0; i < w * h; i++) data.set([br, bg, bb, 255], i * 4);

  const blend = (x: number, y: number, rgb: [number, number, number], a: number, multiply = false) => {
    if (x < 0 || y < 0 || x >= w || y >= h || a <= 0) return;
    const i = (y * w + x) * 4;
    for (let k = 0; k < 3; k++) {
      const dst = data[i + k];
      const src = multiply ? (dst * rgb[k]) / 255 : rgb[k];
      data[i + k] = Math.round(dst + (src - dst) * Math.min(1, a));
    }
  };
  const disc = (cx: number, cy: number, r: number, rgb: [number, number, number], a: number, multiply = false) => {
    const R = Math.max(0.5, r);
    for (let y = Math.floor(cy - R - 1); y <= Math.ceil(cy + R + 1); y++)
      for (let x = Math.floor(cx - R - 1); x <= Math.ceil(cx + R + 1); x++) {
        const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        const cov = Math.max(0, Math.min(1, R + 0.5 - dist));
        if (cov > 0) blend(x, y, rgb, cov * a, multiply);
      }
  };
  for (const l of d.lines) {
    const n = Math.ceil(Math.hypot(l.x2 - l.x1, l.y2 - l.y1) * scale);
    for (let i = 0; i <= n; i++) {
      const t = i / Math.max(1, n);
      disc((l.x1 + (l.x2 - l.x1) * t) * scale, (l.y1 + (l.y2 - l.y1) * t) * scale, (l.width * scale) / 2, hex(l.color), 0.35);
    }
  }
  for (const dot of d.dots) disc(dot.x * scale, dot.y * scale, dot.r * scale, hex(dot.color), 1);
  const order = [...page.strokes.filter((s) => s.pen === 'highlighter'), ...page.strokes.filter((s) => s.pen !== 'highlighter')];
  for (const s of order) {
    const rgb: [number, number, number] = [s.color.r * 255, s.color.g * 255, s.color.b * 255];
    const hl = s.pen === 'highlighter';
    if (hl) {
      // flat band, multiply blend, painted once per pixel
      const seen = new Set<number>();
      const pts = flatten(s, 0.5 / scale);
      for (const p of pts) {
        const r = (p.w * scale) / 2;
        for (let y = Math.floor(p.y * scale - r); y <= p.y * scale + r; y++)
          for (let x = Math.floor(p.x * scale - 1); x <= p.x * scale + 1; x++) {
            const key = y * w + x;
            if (seen.has(key)) continue;
            seen.add(key);
            blend(x, y, rgb, 0.9, true);
          }
      }
      continue;
    }
    for (const p of flatten(s, 0.35 / scale)) disc(p.x * scale, p.y * scale, (p.w * scale) / 2, rgb, 0.85);
  }
  return { w, h, data };
}

function crc32(b: Uint8Array): number {
  let c = ~0;
  for (let i = 0; i < b.length; i++) {
    c ^= b[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

export function toPng(r: Raster): Uint8Array {
  const raw = new Uint8Array((r.w * 4 + 1) * r.h);
  for (let y = 0; y < r.h; y++) raw.set(r.data.subarray(y * r.w * 4, (y + 1) * r.w * 4), y * (r.w * 4 + 1) + 1);
  const chunk = (type: string, body: Uint8Array) => {
    const out = new Uint8Array(12 + body.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, body.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(body, 8);
    dv.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
    return out;
  };
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, r.w);
  dv.setUint32(4, r.h);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const parts = [
    Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', new Uint8Array()),
  ];
  const n = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function toJpeg(r: Raster, quality = 80): Uint8Array {
  return new Uint8Array(jpeg.encode({ width: r.w, height: r.h, data: r.data }, quality).data);
}
