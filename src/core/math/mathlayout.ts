// 2D layout of a parsed formula, like you would write it by hand: fractions stacked,
// root signs drawn over the radicand, limits under/over sums, braces for systems of
// equations, aligned "=" in calculation steps. Units: x-heights (xh); y down, baseline 0.
import type { GlyphInfo } from '../glyphs/glyphs';
import { parseTex, type Cls, type MNode } from './tex';

export interface MathFont {
  glyph(ch: string): GlyphInfo | null;
}

/** a glyph: x = left ink edge, y = where the glyph's own baseline goes, s = size in xh */
export interface MGlyph {
  k: 'g';
  g: GlyphInfo;
  x: number;
  y: number;
  s: number;
}
/** a pen line (fraction bar, root sign, brace …) */
export interface MPath {
  k: 'p';
  pts: { x: number; y: number }[];
}
export type MItem = MGlyph | MPath;

export interface MBox {
  w: number;
  asc: number;
  desc: number;
  items: MItem[];
  cls?: Cls | 'space';
  /** the box is a big operator / function name that takes limits in display style */
  limits?: boolean;
  integral?: boolean;
  /** single character (for spacing rules) */
  ch?: string;
  /** rows of an equation system that were put onto the paper lines (baselines in xh) */
  rows?: { base: number; asc: number; desc: number }[];
}

interface St {
  s: number;
  display: boolean;
  font: MathFont;
  depth: number;
  /** distance of paper lines in xh: rows of equation systems snap to it */
  rowPitch?: number;
  /** this node is the whole formula */
  top: boolean;
}

/** height of the maths axis (fraction bars, middle of + and =) above the baseline, in xh */
export const AXIS = 0.5;
const empty = (): MBox => ({ w: 0, asc: 0, desc: 0, items: [] });

function moved(items: MItem[], dx: number, dy: number): MItem[] {
  return items.map((it) => (it.k === 'g' ? { ...it, x: it.x + dx, y: it.y + dy } : { k: 'p', pts: it.pts.map((p) => ({ x: p.x + dx, y: p.y + dy })) }));
}

function line(x1: number, y1: number, x2: number, y2: number): MPath {
  return { k: 'p', pts: [{ x: x1, y: y1 }, { x: x2, y: y2 }] };
}

function curve(ctrl: [number, number][], steps = 6): MPath {
  const p = (i: number) => ctrl[Math.max(0, Math.min(ctrl.length - 1, i))];
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const [p0, p1, p2, p3] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
    for (let k = 0; k < steps; k++) {
      const t = k / steps, t2 = t * t, t3 = t2 * t;
      const f = (d: 0 | 1) => 0.5 * (2 * p1[d] + (-p0[d] + p2[d]) * t + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t2 + (-p0[d] + 3 * p1[d] - 3 * p2[d] + p3[d]) * t3);
      pts.push({ x: f(0), y: f(1) });
    }
  }
  const last = ctrl[ctrl.length - 1];
  pts.push({ x: last[0], y: last[1] });
  return { k: 'p', pts };
}

// ---------------------------------------------------------------- atoms

function glyphBox(ch: string, st: St, cls: Cls = 'ord'): MBox {
  const g = st.font.glyph(ch);
  const s = st.s;
  if (!g) return { w: 0.4 * s, asc: 0, desc: 0, items: [], cls: 'space' };
  const y = g.dy * s;
  return {
    w: Math.max(g.w * s, 0.12 * s),
    asc: -(g.minY * s + y),
    desc: g.maxY * s + y,
    items: [{ k: 'g', g, x: 0, y, s }],
    cls,
    ch,
  };
}

function textBox(str: string, st: St, cls: Cls = 'ord'): MBox {
  const out = empty();
  out.cls = cls;
  let x = 0;
  let prevInk = false;
  for (const ch of str) {
    if (!ch.trim()) {
      x += 0.5 * st.s;
      prevInk = false;
      continue;
    }
    const b = glyphBox(ch, st);
    if (prevInk) x += 0.13 * st.s;
    out.items.push(...moved(b.items, x, 0));
    out.asc = Math.max(out.asc, b.asc);
    out.desc = Math.max(out.desc, b.desc);
    x += b.w;
    prevInk = true;
  }
  out.w = x;
  return out;
}

/** a stretched delimiter drawn as a pen line from top (negative) to bottom */
function delimPath(ch: string, top: number, bottom: number, s: number): MBox {
  const h = bottom - top;
  const mid = (top + bottom) / 2;
  const w = Math.min(0.26 * s + 0.08 * h, 0.7 * s);
  const items: MItem[] = [];
  const steps = 14;
  switch (ch) {
    case '(':
    case ')': {
      const pts = Array.from({ length: steps + 1 }, (_, i) => {
        const t = i / steps;
        const bulge = Math.sin(Math.PI * t);
        return { x: ch === '(' ? w * (1 - 0.9 * bulge) : w * 0.9 * bulge + 0.04 * w, y: top + h * t };
      });
      items.push({ k: 'p', pts });
      break;
    }
    case '[':
    case ']':
    case '⌈':
    case '⌉':
    case '⌊':
    case '⌋': {
      const left = ch === '[' || ch === '⌈' || ch === '⌊';
      const x0 = left ? w * 0.9 : 0.1 * w;
      const x1 = left ? 0.15 * w : w * 0.85;
      const pts: [number, number][] = [];
      if (ch !== '⌊' && ch !== '⌋') pts.push([x0, top]);
      pts.push([x1, top], [x1, bottom]);
      if (ch !== '⌈' && ch !== '⌉') pts.push([x0, bottom]);
      items.push({ k: 'p', pts: pts.map(([x, y]) => ({ x, y })) });
      break;
    }
    case '{':
    case '}': {
      const flip = (x: number) => (ch === '{' ? x : w - x);
      const k = Math.min(0.14 * h, 0.35 * s);
      items.push(
        curve([
          [flip(w), top],
          [flip(0.55 * w), top + k * 0.6],
          [flip(0.5 * w), top + k * 1.6],
          [flip(0.5 * w), mid - k],
          [flip(0.05 * w), mid],
          [flip(0.5 * w), mid + k],
          [flip(0.5 * w), bottom - k * 1.6],
          [flip(0.55 * w), bottom - k * 0.6],
          [flip(w), bottom],
        ]),
      );
      break;
    }
    case '|':
      items.push(line(0.3 * s, top, 0.3 * s, bottom));
      return { w: 0.6 * s, asc: -top, desc: bottom, items };
    case '∥':
      items.push(line(0.2 * s, top, 0.2 * s, bottom), line(0.45 * s, top, 0.45 * s, bottom));
      return { w: 0.65 * s, asc: -top, desc: bottom, items };
    case '⟨':
      items.push({ k: 'p', pts: [{ x: w, y: top }, { x: 0.1 * w, y: mid }, { x: w, y: bottom }] });
      break;
    case '⟩':
      items.push({ k: 'p', pts: [{ x: 0.1 * w, y: top }, { x: w, y: mid }, { x: 0.1 * w, y: bottom }] });
      break;
    default:
      return { w: 0, asc: -top, desc: bottom, items: [] };
  }
  return { w, asc: -top, desc: bottom, items };
}

/** delimiter around content: the glyph if it is small enough, else a drawn one */
function delimFor(ch: string, asc: number, desc: number, st: St, forceDrawn = false): MBox {
  if (!ch) return { w: 0, asc: 0, desc: 0, items: [] };
  const s = st.s;
  if (!forceDrawn && asc <= 1.55 * s && desc <= 0.55 * s) {
    const b = glyphBox(ch, st);
    return b;
  }
  return delimPath(ch, -(asc + 0.08 * s), desc + 0.08 * s, s);
}

function arrowPath(width: number, st: St, ch: string): MPath[] {
  const s = st.s;
  const y = -AXIS * s;
  const head = 0.2 * s;
  const paths: MPath[] = [];
  if (ch === '⇒' || ch === '⇐') {
    paths.push(line(0, y - 0.12 * s, width, y - 0.12 * s), line(0, y + 0.12 * s, width, y + 0.12 * s));
    const x = ch === '⇒' ? width : 0;
    const d = ch === '⇒' ? -1 : 1;
    paths.push({ k: 'p', pts: [{ x: x + d * head * 1.3, y: y - head * 1.3 }, { x: x - d * 0.04 * s, y }, { x: x + d * head * 1.3, y: y + head * 1.3 }] });
    return paths;
  }
  if (ch === '⇌') {
    paths.push({ k: 'p', pts: [{ x: 0, y: y - 0.12 * s }, { x: width, y: y - 0.12 * s }, { x: width - head, y: y - 0.12 * s - head }] });
    paths.push({ k: 'p', pts: [{ x: width, y: y + 0.12 * s }, { x: 0, y: y + 0.12 * s }, { x: head, y: y + 0.12 * s + head }] });
    return paths;
  }
  paths.push(line(0, y, width, y));
  if (ch !== '←') paths.push({ k: 'p', pts: [{ x: width - head, y: y - head }, { x: width, y }, { x: width - head, y: y + head }] });
  if (ch === '←' || ch === '↔') paths.push({ k: 'p', pts: [{ x: head, y: y - head }, { x: 0, y }, { x: head, y: y + head }] });
  return paths;
}

// ---------------------------------------------------------------- nodes

function layout(n: MNode, st: St): MBox {
  switch (n.t) {
    case 'sym': {
      if (n.scale) {
        const half = (n.scale * 1.45 * st.s) / 2;
        const b = delimFor(n.ch, AXIS * st.s + half, half - AXIS * st.s, st, true);
        return { ...b, cls: n.cls };
      }
      return glyphBox(n.ch, st, n.cls);
    }
    case 'text':
      return textBox(n.s, st);
    case 'fn': {
      const b = textBox(n.name, st, 'op');
      return { ...b, limits: n.limits && st.display };
    }
    case 'bigop':
      return bigOp(n.ch, n.integral, st, n.limits);
    case 'space':
      return { w: n.w * st.s, asc: 0, desc: 0, items: [], cls: 'space' };
    case 'phantom': {
      const b = layout(n.body, { ...st, top: false });
      return { ...b, items: [] };
    }
    case 'style':
      return layout(n.body, { ...st, display: n.display });
    case 'row':
      return row(n.items, st);
    case 'frac':
      return frac(n, st);
    case 'sqrt':
      return sqrt(n, st);
    case 'scripts':
      return scripts(n, st);
    case 'delim':
      return delim(n, st);
    case 'array':
      return array(n, st);
    case 'accent':
      return accent(n.kind, n.body, st);
    case 'stack':
      return stack(n, st);
  }
}

function bigOp(ch: string, integral: boolean, st: St, limits: boolean): MBox {
  const g = st.font.glyph(ch) ?? st.font.glyph(integral ? '∫' : '∑');
  if (!g) return empty();
  const target = (st.display ? (integral ? 2.5 : 2.0) : integral ? 1.75 : 1.45) * st.s;
  const gh = Math.max(0.3, g.maxY - g.minY);
  const k = target / gh;
  const off = -AXIS * st.s - ((g.minY + g.maxY) * k) / 2;
  return {
    w: g.w * k,
    asc: -(g.minY * k + off),
    desc: g.maxY * k + off,
    items: [{ k: 'g', g, x: 0, y: off, s: k }],
    cls: 'op',
    limits: limits && st.display,
    integral,
  };
}

function frac(n: Extract<MNode, { t: 'frac' }>, st: St): MBox {
  const sub = n.size === 'd' ? 0.9 : n.size === 't' ? 0.7 : st.display ? 0.88 : 0.72;
  const cs: St = { ...st, s: Math.max(0.45, st.s * sub), display: false, depth: st.depth + 1, top: false };
  const num = layout(n.num, cs);
  const den = layout(n.den, cs);
  const pad = 0.14 * st.s;
  const w = Math.max(num.w, den.w) + 2 * pad;
  const axis = -AXIS * st.s;
  const gap = (n.bar ? 0.2 : 0.3) * st.s;
  const numBase = axis - gap - num.desc;
  const denBase = axis + gap + den.asc;
  const items: MItem[] = [...moved(num.items, (w - num.w) / 2, numBase), ...moved(den.items, (w - den.w) / 2, denBase)];
  if (n.bar) items.push(line(0.02 * st.s, axis, w, axis));
  return { w, asc: -(numBase - num.asc), desc: denBase + den.desc, items, cls: 'inner' };
}

function sqrt(n: Extract<MNode, { t: 'sqrt' }>, st: St): MBox {
  const s = st.s;
  const body = layout(n.body, { ...st, top: false });
  const top = -(Math.max(body.asc, 1.0 * s) + 0.28 * s);
  const bottom = Math.max(body.desc, 0) + 0.08 * s;
  const h = bottom - top;
  const sw = 0.32 * s + 0.12 * h;
  let shift = 0;
  const items: MItem[] = [];
  if (n.index) {
    const idx = layout(n.index, { ...st, s: Math.max(0.42, s * 0.55), display: false, depth: st.depth + 1, top: false });
    const idxRight = 0.42 * sw;
    shift = Math.max(0, idx.w - idxRight);
    items.push(...moved(idx.items, shift + idxRight - idx.w, top + 0.45 * h - 0.1 * s - idx.desc));
  }
  const bodyX = sw + 0.1 * s;
  items.push({
    k: 'p',
    pts: [
      { x: 0, y: top + 0.62 * h },
      { x: 0.14 * sw, y: top + 0.54 * h },
      { x: 0.44 * sw, y: bottom },
      { x: 0.72 * sw, y: top + 0.35 * h },
      { x: sw, y: top },
      { x: bodyX + body.w + 0.12 * s, y: top },
    ].map((p) => ({ x: p.x + shift, y: p.y })),
  });
  items.push(...moved(body.items, shift + bodyX, 0));
  return { w: shift + bodyX + body.w + 0.16 * s, asc: -top + 0.04 * s, desc: bottom, items, cls: 'ord' };
}

function scripts(n: Extract<MNode, { t: 'scripts' }>, st: St): MBox {
  const base = layout(n.base, { ...st, top: false });
  const isBrace = n.base.t === 'accent' && (n.base.kind === 'overbrace' || n.base.kind === 'underbrace');
  const ls: St = { ...st, s: Math.max(0.42, st.s * (base.limits || isBrace ? 0.7 : 0.65)), display: false, depth: st.depth + 1, top: false };
  const sup = n.sup ? layout(n.sup, ls) : null;
  const sub = n.sub ? layout(n.sub, ls) : null;
  const s = st.s;
  if (base.limits || isBrace) {
    const w = Math.max(base.w, sup?.w ?? 0, sub?.w ?? 0);
    const bx = (w - base.w) / 2;
    const items = moved(base.items, bx, 0);
    let asc = base.asc;
    let desc = base.desc;
    if (sup) {
      const y = -base.asc - 0.14 * s - sup.desc;
      items.push(...moved(sup.items, (w - sup.w) / 2, y));
      asc = -(y - sup.asc);
    }
    if (sub) {
      const y = base.desc + 0.16 * s + sub.asc;
      items.push(...moved(sub.items, (w - sub.w) / 2, y));
      desc = y + sub.desc;
    }
    return { w, asc, desc, items, cls: base.cls };
  }
  let supY = -Math.max(0.72 * s, base.asc - 0.48 * s);
  let subY = Math.max(0.32 * s, base.desc + 0.06 * s);
  if (sup && sub) {
    const clash = supY + sup.desc - (subY - sub.asc) + 0.12 * s;
    if (clash > 0) {
      supY -= clash / 2;
      subY += clash / 2;
    }
  }
  if (base.integral) {
    // limits of an integral: next to its top and bottom end
    if (sup) supY = -base.asc + 0.72 * sup.asc;
    if (sub) subY = base.desc - 0.15 * s;
  }
  const supX = base.integral ? base.w * 0.95 + 0.06 * s : base.w + 0.05 * s;
  const subX = base.integral ? base.w * 0.55 : base.w + 0.03 * s;
  const items = [...base.items];
  let w = base.w;
  let asc = base.asc;
  let desc = base.desc;
  if (sup) {
    items.push(...moved(sup.items, supX, supY));
    w = Math.max(w, supX + sup.w);
    asc = Math.max(asc, -(supY - sup.asc));
  }
  if (sub) {
    items.push(...moved(sub.items, subX, subY));
    w = Math.max(w, subX + sub.w);
    desc = Math.max(desc, subY + sub.desc);
  }
  return { w: w + 0.04 * s, asc, desc, items, cls: base.cls, ch: base.ch };
}

function delim(n: Extract<MNode, { t: 'delim' }>, st: St): MBox {
  const body = layout(n.body, st);
  const s = st.s;
  let asc: number, desc: number;
  if (n.body.t === 'array') {
    asc = body.asc;
    desc = body.desc;
  } else {
    // symmetric around the maths axis, like printed formulas
    const half = Math.max(body.asc - AXIS * s, body.desc + AXIS * s);
    asc = AXIS * s + half;
    desc = half - AXIS * s;
  }
  const drawn = n.body.t === 'array';
  const L = delimFor(n.left, asc, desc, st, drawn);
  const R = delimFor(n.right, asc, desc, st, drawn);
  const gap = (drawn ? 0.22 : 0.1) * s;
  const items = [...L.items, ...moved(body.items, L.w + (L.w ? gap : 0), 0)];
  const rx = L.w + (L.w ? gap : 0) + body.w + (R.w ? gap : 0);
  items.push(...moved(R.items, rx, 0));
  return { w: rx + R.w, asc: Math.max(L.asc, R.asc, body.asc), desc: Math.max(L.desc, R.desc, body.desc), items, cls: 'inner', rows: body.rows };
}

const SNAP_ENVS = new Set(['aligned', 'align', 'gather', 'gathered', 'split', 'eqnarray', 'cases', 'dcases', 'rcases', 'alignat', 'alignedat', 'flalign', 'multline']);
const ALIGN_ENVS = new Set(['aligned', 'align', 'split', 'eqnarray', 'alignat', 'alignedat', 'flalign']);

function array(n: Extract<MNode, { t: 'array' }>, st: St): MBox {
  const s = st.s;
  const cs: St = { ...st, depth: st.depth + 1, top: false, display: SNAP_ENVS.has(n.env) ? st.display : false };
  const cells = n.rows.map((r) => r.map((c) => layout(c, cs)));
  const cols = Math.max(1, ...cells.map((r) => r.length));
  const colW = Array.from({ length: cols }, (_, ci) => Math.max(0, ...cells.map((r) => r[ci]?.w ?? 0)));
  const isAlign = ALIGN_ENVS.has(n.env);
  const isCases = n.env === 'cases' || n.env === 'dcases' || n.env === 'rcases';
  const hasV = n.vlines.length > 0;
  // gaps between columns
  const gapAfter = (ci: number) => {
    if (isAlign) {
      if (ci % 2 === 0) {
        // the right-hand cell usually starts with "=": relation spacing
        const startsRel = cells.some((r) => r[ci + 1]?.items.length && firstCls(n.rows[cells.indexOf(r)][ci + 1]) === 'rel');
        return startsRel ? REL_GAP * s : 0.17 * s;
      }
      return 1.6 * s;
    }
    if (isCases) return 1.0 * s;
    return hasV ? 1.0 * s : 0.9 * s;
  };
  const xs: number[] = [hasV && n.vlines.includes(0) ? 0.4 * s : 0];
  for (let ci = 0; ci < cols; ci++) xs.push(xs[ci] + colW[ci] + (ci < cols - 1 ? gapAfter(ci) : 0));
  let width = xs[cols] + (hasV && n.vlines.includes(cols) ? 0.4 * s : 0);
  const rowAsc = cells.map((r) => Math.max(0.95 * s, ...r.map((c) => c.asc)));
  const rowDesc = cells.map((r) => Math.max(0.25 * s, ...r.map((c) => c.desc)));
  const snap = st.top && st.rowPitch && SNAP_ENVS.has(n.env) ? st.rowPitch : 0;
  const base: number[] = [];
  for (let ri = 0; ri < cells.length; ri++) {
    if (ri === 0) base.push(0);
    else {
      const need = rowDesc[ri - 1] + rowAsc[ri] + (n.hlines.includes(ri) ? 0.5 * s : 0) + (isAlign || isCases ? 0.4 * s : 0.3 * s);
      base.push(base[ri - 1] + (snap ? Math.max(snap, Math.ceil(need / snap - 0.08) * snap) : need));
    }
  }
  const items: MItem[] = [];
  cells.forEach((r, ri) =>
    r.forEach((c, ci) => {
      const a = n.align[ci] ?? 'c';
      const x = xs[ci] + (a === 'r' ? colW[ci] - c.w : a === 'c' ? (colW[ci] - c.w) / 2 : 0);
      items.push(...moved(c.items, x, base[ri]));
    }),
  );
  const top = -rowAsc[0];
  const bottom = base[base.length - 1] + rowDesc[rowDesc.length - 1];
  // table lines of {array}
  const hy = (ri: number) =>
    ri <= 0 ? top - 0.2 * s : ri >= cells.length ? bottom + 0.2 * s : (base[ri - 1] + rowDesc[ri - 1] + base[ri] - rowAsc[ri]) / 2;
  for (const ri of n.hlines) items.push(line(0, hy(ri), width, hy(ri)));
  const vx = (ci: number) => (ci <= 0 ? 0 : ci >= cols ? width : xs[ci] - gapAfter(ci - 1) / 2);
  for (const ci of n.vlines) items.push(line(vx(ci), n.hlines.includes(0) ? hy(0) : top - 0.15 * s, vx(ci), n.hlines.includes(cells.length) ? hy(cells.length) : bottom + 0.15 * s));
  let asc = -top + (n.hlines.includes(0) ? 0.25 * s : 0);
  let desc = bottom + (n.hlines.includes(cells.length) ? 0.25 * s : 0);
  let out: MItem[] = items;
  if (!snap) {
    // centre on the maths axis
    const shift = -AXIS * s - (desc - asc) / 2;
    out = moved(items, 0, shift);
    asc -= shift;
    desc += shift;
  }
  width = Math.max(width, 0);
  const rows = snap ? base.map((b, ri) => ({ base: b, asc: rowAsc[ri], desc: rowDesc[ri] })) : undefined;
  return { w: width, asc, desc, items: out, cls: 'inner', rows };
}

function firstCls(n: MNode | undefined): Cls | undefined {
  if (!n) return undefined;
  if (n.t === 'sym') return n.cls;
  if (n.t === 'row') return firstCls(n.items[0]);
  if (n.t === 'scripts') return firstCls(n.base);
  return undefined;
}

function accent(kind: string, body: MNode, st: St): MBox {
  const s = st.s;
  const b = layout(body, { ...st, top: false });
  const items = [...b.items];
  const w = Math.max(b.w, 0.5 * s);
  const bx = (w - b.w) / 2;
  const it = moved(items, bx, 0);
  let asc = b.asc;
  let desc = b.desc;
  const yTop = -(Math.max(b.asc, 1 * s) + 0.16 * s);
  switch (kind) {
    case 'vec':
    case 'overrightarrow':
    case 'overleftarrow': {
      const y = yTop - 0.05 * s;
      const x1 = kind === 'vec' ? w * 0.08 : 0;
      const x2 = kind === 'vec' ? w * 0.95 : w;
      it.push(line(x1, y, x2, y));
      const head = 0.16 * s;
      if (kind !== 'overleftarrow') it.push({ k: 'p', pts: [{ x: x2 - head, y: y - head * 0.8 }, { x: x2, y }, { x: x2 - head, y: y + head * 0.8 }] });
      else it.push({ k: 'p', pts: [{ x: x1 + head, y: y - head * 0.8 }, { x: x1, y }, { x: x1 + head, y: y + head * 0.8 }] });
      asc = -(y - head);
      break;
    }
    case 'bar':
    case 'overline':
      it.push(line(0.04 * w, yTop, w * 0.98, yTop));
      asc = -yTop + 0.05 * s;
      break;
    case 'underline': {
      const y = b.desc + 0.18 * s;
      it.push(line(0, y, w, y));
      desc = y + 0.05 * s;
      break;
    }
    case 'hat':
    case 'widehat':
    case 'check': {
      const d = kind === 'check' ? -1 : 1;
      it.push({ k: 'p', pts: [{ x: 0.2 * w, y: yTop + d * 0.1 * s }, { x: 0.5 * w, y: yTop - d * 0.12 * s }, { x: 0.8 * w, y: yTop + d * 0.1 * s }] });
      asc = -yTop + 0.18 * s;
      break;
    }
    case 'tilde':
    case 'widetilde':
      it.push(curve([[0.15 * w, yTop + 0.05 * s], [0.35 * w, yTop - 0.1 * s], [0.65 * w, yTop + 0.08 * s], [0.85 * w, yTop - 0.07 * s]]));
      asc = -yTop + 0.15 * s;
      break;
    case 'dot':
    case 'ddot':
    case 'mathring': {
      const xs = kind === 'ddot' ? [0.35 * w, 0.65 * w] : [0.5 * w];
      for (const x of xs) it.push(line(x, yTop, x + 0.03 * s, yTop + 0.02 * s));
      asc = -yTop + 0.06 * s;
      break;
    }
    case 'boxed': {
      const p = 0.28 * s;
      const top = -(b.asc + p);
      const bot = b.desc + p;
      const boxed = moved(items, p, 0);
      boxed.push({ k: 'p', pts: [{ x: 0, y: top }, { x: b.w + 2 * p, y: top }, { x: b.w + 2 * p, y: bot }, { x: 0, y: bot }, { x: 0, y: top - 0.02 * s }] });
      return { w: b.w + 2 * p, asc: -top + 0.05 * s, desc: bot + 0.05 * s, items: boxed, cls: 'ord' };
    }
    case 'cancel':
    case 'bcancel':
    case 'xcancel':
      if (kind !== 'bcancel') it.push(line(bx, b.desc, bx + b.w, -b.asc));
      if (kind !== 'cancel') it.push(line(bx, -b.asc, bx + b.w, b.desc));
      break;
    case 'overbrace':
    case 'underbrace': {
      const over = kind === 'overbrace';
      const y = over ? yTop : b.desc + 0.15 * s;
      const d = over ? -1 : 1;
      const k = 0.16 * s;
      it.push(
        curve([
          [0, y],
          [0.08 * w, y + d * k],
          [0.45 * w, y + d * k],
          [0.5 * w, y + d * 2 * k],
          [0.55 * w, y + d * k],
          [0.92 * w, y + d * k],
          [w, y],
        ]),
      );
      if (over) asc = -(y - 2 * k);
      else desc = y + 2 * k;
      break;
    }
  }
  return { w, asc, desc, items: it, cls: b.cls ?? 'ord' };
}

function stack(n: Extract<MNode, { t: 'stack' }>, st: St): MBox {
  const s = st.s;
  const ls: St = { ...st, s: Math.max(0.42, s * 0.65), display: false, depth: st.depth + 1, top: false };
  const over = n.over ? layout(n.over, ls) : null;
  const under = n.under ? layout(n.under, ls) : null;
  let body: MBox;
  if (n.body.t === 'sym' && '→←⇒⇐⇌↔'.includes(n.body.ch)) {
    const width = Math.max(1.3 * s, (over?.w ?? 0) + 0.5 * s, (under?.w ?? 0) + 0.5 * s);
    body = { w: width, asc: (AXIS + 0.25) * s, desc: -(AXIS - 0.25) * s, items: arrowPath(width, st, n.body.ch), cls: 'rel' };
  } else body = layout(n.body, { ...st, top: false });
  const w = Math.max(body.w, over?.w ?? 0, under?.w ?? 0);
  const items = moved(body.items, (w - body.w) / 2, 0);
  let asc = body.asc;
  let desc = body.desc;
  if (over) {
    const y = -body.asc - 0.08 * s - over.desc;
    items.push(...moved(over.items, (w - over.w) / 2, y));
    asc = -(y - over.asc);
  }
  if (under) {
    const y = body.desc + 0.1 * s + under.asc;
    items.push(...moved(under.items, (w - under.w) / 2, y));
    desc = y + under.desc;
  }
  return { w, asc, desc, items, cls: n.body.t === 'sym' ? n.body.cls : 'ord' };
}

// ---------------------------------------------------------------- rows

const OPENERS = '([{⟨|∥⌈⌊';
const CLOSERS: Record<string, string> = { '(': ')', '[': ']', '{': '}', '⟨': '⟩', '|': '|', '∥': '∥', '⌈': '⌉', '⌊': '⌋' };
const isDigit = (b?: MBox) => !!b?.ch && /^[0-9]$/.test(b.ch);

function row(nodes: MNode[], st: St): MBox {
  const childSt: St = { ...st, top: st.top && nodes.length === 1 };
  const boxes = nodes.map((nd) => layout(nd, childSt));
  // unary minus/plus: no spacing
  boxes.forEach((b, i) => {
    if (b.cls !== 'bin') return;
    const prev = boxes.slice(0, i).reverse().find((x) => x.cls !== 'space');
    if (!prev || ['bin', 'rel', 'open', 'punct', 'op'].includes(prev.cls ?? '')) b.cls = 'ord';
  });
  // decimal comma/point between digits: 3,5
  boxes.forEach((b, i) => {
    if ((b.ch === ',' || b.ch === '.') && isDigit(boxes[i - 1]) && isDigit(boxes[i + 1])) b.cls = 'ord';
  });
  // parentheses around tall content grow with it
  for (let i = 0; i < boxes.length; i++) {
    const o = boxes[i];
    if (!o.ch || !OPENERS.includes(o.ch) || nodes[i].t !== 'sym' || (nodes[i] as { scale?: number }).scale) continue;
    const close = CLOSERS[o.ch];
    let depth = 0;
    let j = i + 1;
    for (; j < boxes.length; j++) {
      const ch = boxes[j].ch;
      if (ch === close && nodes[j].t === 'sym' && depth === 0) break;
      if (ch === o.ch && close !== o.ch) depth++;
      else if (ch === close) depth--;
    }
    if (j >= boxes.length) continue;
    const inner = boxes.slice(i + 1, j);
    const asc = Math.max(0, ...inner.map((b) => b.asc));
    const desc = Math.max(0, ...inner.map((b) => b.desc));
    if (asc > 1.6 * st.s || desc > 0.6 * st.s) {
      const half = Math.max(asc - AXIS * st.s, desc + AXIS * st.s);
      const a = AXIS * st.s + half;
      const d = half - AXIS * st.s;
      boxes[i] = { ...delimPath(o.ch, -(a + 0.08 * st.s), d + 0.08 * st.s, st.s), cls: 'open', ch: o.ch };
      boxes[j] = { ...delimPath(close, -(a + 0.08 * st.s), d + 0.08 * st.s, st.s), cls: 'close', ch: close };
    }
  }
  const out = empty();
  out.cls = boxes.length === 1 ? boxes[0].cls : 'ord';
  if (boxes.length === 1) {
    out.ch = boxes[0].ch;
    out.limits = boxes[0].limits;
    out.integral = boxes[0].integral;
  }
  // tighter spacing only in small (script) sizes, like printed maths
  const k = st.s < 0.8 ? 0.6 : 1;
  let x = 0;
  let prev: MBox | null = null;
  for (const b of boxes) {
    if (prev && b.cls !== 'space' && prev.cls !== 'space') x += gap(prev, b, st.s, k);
    out.items.push(...moved(b.items, x, 0));
    out.asc = Math.max(out.asc, b.asc);
    out.desc = Math.max(out.desc, b.desc);
    x += b.w;
    prev = b.cls === 'space' ? prev : b;
    if (b.cls === 'space') prev = null;
  }
  out.w = x;
  return out;
}

/** space around relations (=, <, →) and binary operators (+, −, ·), in x-heights */
export const REL_GAP = 0.62;
export const BIN_GAP = 0.5;

function gap(a: MBox, b: MBox, s: number, k: number): number {
  const ca = a.cls ?? 'ord';
  const cb = b.cls ?? 'ord';
  if (ca === 'rel' || cb === 'rel') return REL_GAP * s * k;
  if (ca === 'bin' || cb === 'bin') return BIN_GAP * s * k;
  if (ca === 'punct') return 0.45 * s;
  if (cb === 'punct') return 0.08 * s;
  if (ca === 'op') return cb === 'open' ? 0.1 * s : 0.3 * s;
  if (ca === 'open' || cb === 'close') return 0.1 * s;
  if (ca === 'inner' || cb === 'inner') return 0.25 * s;
  if (isDigit(a) && isDigit(b)) return 0.14 * s;
  return 0.17 * s;
}

// ---------------------------------------------------------------- entry

export interface MathOptions {
  display: boolean;
  font: MathFont;
  /** paper line distance in xh (display formulas: rows of systems land on the lines) */
  rowPitch?: number;
}

export function layoutMath(tex: string, o: MathOptions): MBox {
  const { node } = parseTex(tex);
  return layout(node, { s: 1, display: o.display, font: o.font, depth: 0, rowPitch: o.rowPitch, top: true });
}

/**
 * A one-line formula cut after its top-level relations and operators (=, <, +, −), so
 * that long formulas in running text can wrap like words. `gap` is the space (xh) that
 * belongs in front of a piece when it stays on the same line.
 */
export function layoutMathChunks(tex: string, o: MathOptions): { box: MBox; gap: number }[] {
  const { node, multiline } = parseTex(tex);
  const st: St = { s: 1, display: o.display, font: o.font, depth: 0, top: false };
  if (multiline || node.t !== 'row') return [{ box: layout(node, { ...st, top: true, rowPitch: o.rowPitch }), gap: 0 }];
  const chunks: { items: MNode[]; gap: number }[] = [{ items: [], gap: 0 }];
  let depth = 0;
  node.items.forEach((it, i) => {
    const cur = chunks[chunks.length - 1];
    cur.items.push(it);
    if (it.t !== 'sym') return;
    if (it.cls === 'open') depth++;
    else if (it.cls === 'close') depth = Math.max(0, depth - 1);
    else if (depth === 0 && (it.cls === 'rel' || it.cls === 'bin') && i < node.items.length - 1) {
      // not after a unary sign ("= −3") and not when the piece is only the operator
      const prev = cur.items[cur.items.length - 2];
      const prevCls = prev?.t === 'sym' ? prev.cls : prev ? 'ord' : undefined;
      const next = node.items[i + 1];
      if (!prevCls || prevCls === 'rel' || prevCls === 'bin' || prevCls === 'open') return;
      if (next.t === 'sym' && (next.cls === 'rel' || next.cls === 'close' || next.cls === 'punct')) return;
      chunks.push({ items: [], gap: it.cls === 'rel' ? REL_GAP : BIN_GAP });
    }
  });
  return chunks
    .filter((ch) => ch.items.length)
    .map((ch) => ({ box: layout(ch.items.length === 1 ? ch.items[0] : { t: 'row', items: ch.items }, st), gap: ch.gap }));
}
