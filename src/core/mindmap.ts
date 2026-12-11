// Mind maps the way you draw them by hand: the main topic in a loop in the middle,
// branches to both sides, every topic written on its own branch line. Sizes shrink until
// the map fits the space left on the page (or a fresh page).
import type { Word } from './layout';
import type { Rng } from './rng';
import type { MindNode, Run } from './text/parse';

/** what the mind map needs from the page writer */
export interface MindmapPen {
  xh: number;
  rng: Rng;
  messiness: number;
  tokens(runs: Run[], sizeMul: number): Toks;
  emitWord(word: Word, x: number, baseline: number): void;
  path(pts: { x: number; y: number }[]): void;
  /** free space for the map on the current page */
  area(): { top: number; bottom: number; left: number; right: number; atTop: boolean };
  newPage(): void;
  /** the map ends at y: continue writing below it */
  finish(bottom: number): void;
}

type Toks = { word: Word; gap: number; br?: boolean }[];

interface Label {
  lines: { items: { word: Word; x: number }[]; width: number }[];
  w: number;
  h: number;
  xh: number;
  lineGap: number;
}

interface LNode {
  toks: Toks;
  label: Label;
  depth: number;
  side: 1 | -1;
  children: LNode[];
  leaves: number;
  /** height of this branch with everything below it */
  span: number;
  y: number;
  /** x of the label's left edge */
  x: number;
}

function natural(toks: Toks): { full: number; word: number } {
  return { full: toks.reduce((s, t, i) => s + t.word.width + (i ? t.gap : 0), 0), word: Math.max(0, ...toks.map((t) => t.word.width)) };
}

function wrap(toks: Toks, maxW: number, xh: number): Label {
  const lines: Label['lines'] = [{ items: [], width: 0 }];
  for (const t of toks) {
    const cur = lines[lines.length - 1];
    const x = cur.items.length ? cur.width + t.gap : 0;
    if (cur.items.length && (t.br || x + t.word.width > maxW + 0.01)) lines.push({ items: [{ word: t.word, x: 0 }], width: t.word.width });
    else {
      cur.items.push({ word: t.word, x });
      cur.width = x + t.word.width;
    }
  }
  const lineGap = 2.15 * xh;
  return { lines, w: Math.max(...lines.map((l) => l.width)), h: lines.length * lineGap, xh, lineGap };
}

const sizeOf = (depth: number) => (depth === 0 ? 1.2 : depth === 1 ? 1.05 : 0.95);

interface Plan {
  fits: boolean;
  root: Label;
  ellW: number;
  ellH: number;
  nodes: LNode[];
  colW: { [side: number]: number[] };
  conn: number;
  leftW: number;
  rightW: number;
  height: number;
  width: number;
  xh: number;
}

function plan(pen: MindmapPen, root: MindNode, s: number, area: ReturnType<MindmapPen['area']>): Plan {
  const W = area.right - area.left;
  const H = area.bottom - area.top;
  const xh = pen.xh * s;
  const conn = 2.1 * xh;
  const build = (n: MindNode, depth: number, side: 1 | -1): LNode => {
    const children = n.children.map((ch) => build(ch, depth + 1, side));
    return {
      toks: pen.tokens(n.runs, s * sizeOf(depth)),
      label: { lines: [], w: 0, h: 0, xh: 0, lineGap: 0 },
      depth,
      side,
      children,
      leaves: Math.max(1, children.reduce((a, c) => a + c.leaves, 0)),
      span: 0,
      y: 0,
      x: 0,
    };
  };
  const rootToks = pen.tokens(root.runs, s * sizeOf(0));
  const top = root.children.map((ch) => build(ch, 1, 1));
  // balance the two sides by the number of end points
  const total = top.reduce((a, n) => a + n.leaves, 0);
  let acc = 0;
  top.forEach((n, i) => {
    const right = i === 0 || (acc < total / 2 && i < top.length - (top.length > 1 ? 1 : 0));
    acc += n.leaves;
    const setSide = (x: LNode, side: 1 | -1) => {
      x.side = side;
      x.children.forEach((ch) => setSide(ch, side));
    };
    setSide(n, right ? 1 : -1);
  });
  const all: LNode[] = [];
  const walk = (n: LNode) => {
    all.push(n);
    n.children.forEach(walk);
  };
  top.forEach(walk);

  const rootNat = natural(rootToks);
  const rootLabel = wrap(rootToks, Math.max(rootNat.word, Math.min(rootNat.full, 0.3 * W)), xh * sizeOf(0));
  const ellW = rootLabel.w + 2.6 * xh;
  const ellH = rootLabel.h + 1.5 * xh;
  const sides = ([1, -1] as const).filter((side) => all.some((n) => n.side === side));
  const sideW = (W - ellW) / Math.max(1, sides.length);
  const colW: Plan['colW'] = { 1: [], [-1]: [] };
  for (const side of sides) {
    const nodes = all.filter((n) => n.side === side);
    const depth = Math.max(...nodes.map((n) => n.depth));
    for (let d = 1; d <= depth; d++) {
      const at = nodes.filter((n) => n.depth === d);
      const nat = at.map((n) => natural(n.toks));
      const cap = Math.max(...nat.map((x) => x.word), Math.min(Math.max(...nat.map((x) => x.full)), sideW / depth - conn));
      for (const n of at) n.label = wrap(n.toks, cap, xh * sizeOf(d));
      colW[side][d - 1] = Math.max(...at.map((n) => n.label.w));
    }
  }
  const sideWidth = (side: 1 | -1) => colW[side].reduce((a, w) => a + conn + w + 0.6 * xh, 0);
  const rightW = sideWidth(1);
  const leftW = sideWidth(-1);
  const gapY = 1.1 * xh;
  const spanOf = (n: LNode): number => {
    const kids = n.children.reduce((a, ch) => a + spanOf(ch), 0);
    n.span = Math.max(n.label.h + gapY, kids);
    return n.span;
  };
  top.forEach(spanOf);
  const sideH = (side: 1 | -1) => top.filter((n) => n.side === side).reduce((a, n) => a + n.span, 0);
  const height = Math.max(ellH, sideH(1), sideH(-1)) + 0.4 * xh;
  const width = leftW + ellW + rightW;
  return { fits: width <= W + 0.5 && height <= H, root: rootLabel, ellW, ellH, nodes: top, colW, conn, leftW, rightW, height, width, xh };
}

function emitLabel(pen: MindmapPen, l: Label, x: number, yCenter: number, alignRight: boolean): number {
  const top = yCenter - l.h / 2;
  let base = 0;
  l.lines.forEach((line, k) => {
    base = top + (k + 0.5) * l.lineGap + 0.55 * l.xh;
    const dx = alignRight ? l.w - line.width : 0;
    for (const it of line.items) pen.emitWord(it.word, x + dx + it.x, base);
  });
  return base;
}

function bezier(a: { x: number; y: number }, b: { x: number; y: number }, bend = 0.5): { x: number; y: number }[] {
  const mx = (b.x - a.x) * bend;
  const p1 = { x: a.x + mx, y: a.y };
  const p2 = { x: b.x - mx, y: b.y };
  return Array.from({ length: 17 }, (_, i) => {
    const t = i / 16;
    const u = 1 - t;
    return {
      x: u * u * u * a.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * b.x,
      y: u * u * u * a.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * b.y,
    };
  });
}

// a small map may be written a bit larger than the text, a big one gets smaller
const SIZES = [1.25, 1.12, 1, 0.9, 0.8, 0.72, 0.65, 0.58, 0.52, 0.46];

export function layoutMindmap(pen: MindmapPen, root: MindNode) {
  let area = pen.area();
  let p: Plan | null = null;
  for (const s of SIZES) {
    p = plan(pen, root, s, area);
    if (p.fits) break;
  }
  if (!p!.fits && !area.atTop) {
    pen.newPage();
    area = pen.area();
    for (const s of SIZES) {
      p = plan(pen, root, s, area);
      if (p.fits) break;
    }
  }
  draw(pen, p!, area);
}

function draw(pen: MindmapPen, p: Plan, area: ReturnType<MindmapPen['area']>) {
  const { xh, conn } = p;
  const W = area.right - area.left;
  const x0 = area.left + Math.max(0, (W - p.width) / 2);
  const top = area.top + 0.2 * xh;
  const cx = x0 + p.leftW + p.ellW / 2;
  const cy = top + p.height / 2;
  const rx = p.ellW / 2;
  const ry = p.ellH / 2;
  const m = pen.messiness;

  // main topic in a hand-drawn loop
  emitLabel(pen, p.root, cx - p.root.w / 2, cy, false);
  const start = pen.rng.next() * Math.PI * 2;
  const loop = Array.from({ length: 49 }, (_, i) => {
    const a = start + (i / 48) * (Math.PI * 2 + 0.35);
    const k = 1 + 0.03 * m * Math.sin(a * 2 + start) + (i / 48) * 0.05;
    return { x: cx + rx * k * Math.cos(a), y: cy + ry * k * Math.sin(a) };
  });
  pen.path(loop);

  const colX = (side: 1 | -1, depth: number) => {
    let d = p.ellW / 2;
    for (let i = 0; i < depth - 1; i++) d += conn + p.colW[side][i] + 0.6 * xh;
    return d + conn;
  };
  const place = (n: LNode, y0: number) => {
    n.y = y0 + n.span / 2;
    const off = colX(n.side, n.depth);
    n.x = n.side === 1 ? cx + off : cx - off - n.label.w;
    let y = n.y - n.children.reduce((a, ch) => a + ch.span, 0) / 2;
    for (const ch of n.children) {
      place(ch, y);
      y += ch.span;
    }
  };
  for (const side of [1, -1] as const) {
    const nodes = p.nodes.filter((n) => n.side === side);
    let y = cy - nodes.reduce((a, n) => a + n.span, 0) / 2;
    for (const n of nodes) {
      place(n, y);
      y += n.span;
    }
  }

  const branch = (n: LNode, from: { x: number; y: number } | null) => {
    const lastBase = emitLabel(pen, n.label, n.x, n.y, n.side === -1);
    const uy = lastBase + 0.5 * n.label.xh;
    const inner = { x: n.side === 1 ? n.x - 0.3 * xh : n.x + n.label.w + 0.3 * xh, y: uy };
    const outer = { x: n.side === 1 ? n.x + n.label.w + 0.4 * xh : n.x - 0.4 * xh, y: uy };
    let a = from;
    if (!a) {
      // from the edge of the loop, in the direction of the branch
      const t = Math.atan2((inner.y - cy) / ry, (inner.x - cx) / rx);
      a = { x: cx + rx * 1.04 * Math.cos(t), y: cy + ry * 1.04 * Math.sin(t) };
    }
    pen.path([...bezier(a, inner, 0.55), outer]);
    for (const ch of n.children) branch(ch, outer);
  };
  for (const n of p.nodes) branch(n, null);
  pen.finish(top + p.height);
}
