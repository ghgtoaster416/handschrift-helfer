// Paper: sizes, rulings, colours. Produces drawing primitives shared by the
// canvas preview, the PDF export and the GoodNotes background PDF.

export const MM = 72 / 25.4; // pt per mm

export type PaperFormat = 'goodnotes' | 'a4' | 'a5' | 'letter';
export type PaperKind = 'blank' | 'ruled-narrow' | 'ruled' | 'ruled-wide' | 'squared' | 'dotted' | 'cornell';
export type PaperColor = 'white' | 'yellow' | 'dark';

export interface PaperSettings {
  format: PaperFormat;
  kind: PaperKind;
  color: PaperColor;
  landscape: boolean;
  /** vertical margin line ("Rand") on the left */
  marginLine: boolean;
}

export const DEFAULT_PAPER: PaperSettings = {
  format: 'goodnotes',
  kind: 'squared',
  color: 'white',
  landscape: false,
  marginLine: false,
};

/** Page sizes in pt (portrait). 'goodnotes' is GoodNotes' own "Standard" page. */
export const FORMATS: Record<PaperFormat, { w: number; h: number; label: string }> = {
  goodnotes: { w: 455.04, h: 588.45, label: 'GoodNotes Standard' },
  a4: { w: 595.28, h: 841.89, label: 'A4' },
  a5: { w: 419.53, h: 595.28, label: 'A5' },
  letter: { w: 612, h: 792, label: 'US Letter' },
};

export const KINDS: Record<PaperKind, string> = {
  blank: 'Blanko',
  'ruled-narrow': 'Liniert (eng)',
  ruled: 'Liniert',
  'ruled-wide': 'Liniert (weit)',
  squared: 'Kariert',
  dotted: 'Gepunktet',
  cornell: 'Cornell',
};

export const PAPER_COLORS: Record<PaperColor, { bg: string; line: string; margin: string; label: string; goodnotes: 'White' | 'Yellow' | 'Dark' }> = {
  white: { bg: '#ffffff', line: '#cdd8e3', margin: '#e8a3a3', label: 'Weiß', goodnotes: 'White' },
  yellow: { bg: '#f8f7e9', line: '#d9d3b4', margin: '#e0a08f', label: 'Gelb', goodnotes: 'Yellow' },
  dark: { bg: '#2b2b2d', line: '#4f5259', margin: '#7a4a4a', label: 'Schwarz', goodnotes: 'Dark' },
};

export interface PageGeometry {
  width: number;
  height: number;
  /** distance between writing lines in pt */
  pitch: number;
  /** y of the first writing line (baseline) */
  firstLine: number;
  /** last usable baseline */
  lastLine: number;
  left: number;
  right: number;
  /** grid cell size for squared/dotted, else 0 */
  cell: number;
}

export function pageSize(p: PaperSettings): { w: number; h: number } {
  const f = FORMATS[p.format];
  return p.landscape ? { w: f.h, h: f.w } : { w: f.w, h: f.h };
}

/** Line spacing in pt for each ruling, scaled to the page width so small pages stay proportional. */
function basePitch(p: PaperSettings): number {
  switch (p.kind) {
    case 'ruled-narrow':
      return 6.35 * MM;
    case 'ruled-wide':
      return 8.7 * MM;
    case 'squared':
    case 'dotted':
      return 5 * MM;
    default:
      return 7.1 * MM;
  }
}

export function geometry(p: PaperSettings, lineSpacingFactor = 1): PageGeometry {
  const { w, h } = pageSize(p);
  const cell = p.kind === 'squared' || p.kind === 'dotted' ? 5 * MM : 0;
  const pitch = basePitch(p) * lineSpacingFactor;
  const top = p.kind === 'cornell' ? 22 * MM : 16 * MM;
  const bottomReserve = p.kind === 'cornell' ? 45 * MM : 12 * MM;
  let left = p.marginLine ? 25 * MM + 3 * MM : 12 * MM;
  if (p.kind === 'cornell') left = 0.3 * w + 3 * MM;
  const right = w - 10 * MM;
  // snap the first baseline onto the ruling / grid (the grid is centred on the page)
  const off = cell ? (h % cell) / 2 : 0;
  const snap = cell || basePitch(p);
  const firstLine = off + Math.ceil((top - off) / snap) * snap;
  return { width: w, height: h, pitch, firstLine, lastLine: h - bottomReserve, left, right, cell };
}

export interface PaperLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  color: string;
}

export interface PaperDrawing {
  bg: string;
  lines: PaperLine[];
  dots: { x: number; y: number; r: number; color: string }[];
}

export function paperDrawing(p: PaperSettings): PaperDrawing {
  const { w, h } = pageSize(p);
  const col = PAPER_COLORS[p.color];
  const lines: PaperLine[] = [];
  const dots: PaperDrawing['dots'] = [];
  const thin = 0.45;
  if (p.kind === 'squared') {
    const c = 5 * MM;
    for (let x = (w % c) / 2; x <= w; x += c) lines.push({ x1: x, y1: 0, x2: x, y2: h, width: thin, color: col.line });
    for (let y = (h % c) / 2; y <= h; y += c) lines.push({ x1: 0, y1: y, x2: w, y2: y, width: thin, color: col.line });
  } else if (p.kind === 'dotted') {
    const c = 5 * MM;
    for (let x = (w % c) / 2; x <= w; x += c)
      for (let y = (h % c) / 2; y <= h; y += c) dots.push({ x, y, r: 0.55, color: col.line });
  } else if (p.kind !== 'blank') {
    const g = geometry(p);
    const top = p.kind === 'cornell' ? g.firstLine : g.firstLine;
    for (let y = top; y <= g.lastLine + 0.1; y += g.pitch) lines.push({ x1: 0, y1: y, x2: w, y2: y, width: thin, color: col.line });
    if (p.kind === 'cornell') {
      const cue = 0.3 * w;
      lines.push({ x1: cue, y1: g.firstLine - g.pitch, x2: cue, y2: g.lastLine + 4 * MM, width: 0.8, color: col.margin });
      lines.push({ x1: 0, y1: g.lastLine + 4 * MM, x2: w, y2: g.lastLine + 4 * MM, width: 0.8, color: col.margin });
      lines.push({ x1: 0, y1: g.firstLine - g.pitch, x2: w, y2: g.firstLine - g.pitch, width: 0.8, color: col.margin });
    }
  }
  if (p.marginLine && p.kind !== 'cornell') {
    lines.push({ x1: 25 * MM, y1: 0, x2: 25 * MM, y2: h, width: 0.8, color: col.margin });
  }
  return { bg: col.bg, lines, dots };
}
