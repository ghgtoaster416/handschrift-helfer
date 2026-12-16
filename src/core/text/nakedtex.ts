// Formulas pasted WITHOUT $…$ around them, e.g. "A \cdot \vec{x} = \vec{b}" as the Claude app copies it.
// Without this they were written letter by letter, backslashes included. A piece of text counts as a
// formula when it holds a command the maths layout knows (\cdot, \frac …) or TeX-only syntax (x^2, a_1,
// x_{12}, \\ …); the neighbouring maths-like pieces (=, +, 3x, (a)) join it, ordinary words never do.
import { isTexCommand } from '../math/tex';

export interface Piece {
  text: string;
  /** set when this piece is a formula */
  tex?: string;
}

interface Chunk {
  s: number;
  e: number;
  t: string;
  k: Kind;
}

/** tex: certainly maths; maths: could belong to a formula (=, 3x, (a)); text: a word */
type Kind = 'tex' | 'maths' | 'text';

const MATHS_CHARS = /^[0-9A-Za-z.,+\-−*/=<>≤≥≠≈≡±∓×·÷:|!'&()[\]{}\\→←↔⇒⇐⇔∞√∑∫∂∈∉⊂⊆∪∩°²³Ͱ-Ͽ]+$/;
const NOT_MATHS = /:\/\/|www\.|@|\.(?:com|de|org|net|txt|pdf|png|jpg|html?)\b/i;

function kind(t: string): Kind {
  if (NOT_MATHS.test(t)) return 'text';
  for (const m of t.matchAll(/\\([A-Za-z]+)/g)) if (isTexCommand(m[1])) return 'tex';
  if (/\\[{},;|]/.test(t) || /\\\\$/.test(t) || /^\\\\/.test(t)) return 'tex'; // \{ \} \, \; and line breaks \\
  if (/[_^]\{/.test(t) || /\^[0-9]/.test(t)) return 'tex'; // x_{12}, x^{n+1}, x^2, mc^2
  // a_1, x_i, (a+b)^n: a single-letter base (my_file_name is not maths)
  if (/(?:^|[^A-Za-zÄÖÜäöüß])[A-Za-z][_^][A-Za-z0-9]/.test(t) || /[)\]}][_^][A-Za-z0-9]/.test(t)) return 'tex';
  if (/&\s*(?:[=<>≤≥≈]|\\)/.test(t)) return 'tex'; // &= alignment
  if (/^d[bcdfghj-np-tv-zA-Z][.,]?$/.test(t)) return 'maths'; // dx, dt, dV (not "du", "da")
  if (MATHS_CHARS.test(t) && !/[A-Za-z]{2,}/.test(t) && !/[A-Za-z]\.[A-Za-z]/.test(t)) return 'maths';
  return 'text';
}

/** pieces of a line split at spaces that are not inside {…} */
function chunks(line: string): Chunk[] {
  const out: Chunk[] = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i <= line.length; i++) {
    const c = line[i];
    if (c === undefined || (/\s/.test(c) && depth === 0)) {
      if (start >= 0) {
        const t = line.slice(start, i);
        out.push({ s: start, e: i, t, k: kind(t) });
        start = -1;
      }
      continue;
    }
    if (start < 0) start = i;
    if (c === '\\' && i + 1 < line.length) i++; // \{ \} \\ and "\ " belong to the chunk
    else if (c === '{') depth++;
    else if (c === '}') depth = Math.max(0, depth - 1);
  }
  return out;
}

const count = (t: string, ch: string) => t.split(ch).length - 1;
/** a bare % starts a comment in TeX: here it is meant as a percent sign */
const escapePercent = (tex: string) => tex.replace(/(?<!\\)%/g, '\\%');

/** Splits text into plain parts and formulas that were pasted without $…$. */
export function splitNakedTex(s: string): Piece[] {
  if (!/[\\_^]/.test(s)) return [{ text: s }];
  const cs = chunks(s);
  const out: Piece[] = [];
  let pos = 0;
  for (let a = 0; a < cs.length; ) {
    if (cs[a].k === 'text') {
      a++;
      continue;
    }
    let b = a;
    while (b + 1 < cs.length && cs[b + 1].k !== 'text') b++;
    let lo = a;
    let hi = b;
    // a dash or colon between words is punctuation, not a minus sign
    while (lo <= hi && cs[lo].k === 'maths' && /^[-–—:;,.!]+$/.test(cs[lo].t)) lo++;
    while (hi >= lo && cs[hi].k === 'maths' && /^[-–—:;,.!]+$/.test(cs[hi].t)) hi--;
    if (lo <= hi && cs.slice(lo, hi + 1).some((c) => c.k === 'tex')) {
      let start = cs[lo].s;
      let end = cs[hi].e;
      let t = s.slice(start, end);
      const trim = () => {
        // the full stop or comma after a formula belongs to the sentence
        const m = /(?<!\\)[.,;:?]+$/.exec(t);
        if (m) end -= m[0].length;
        t = s.slice(start, end);
        // a bracket opened or closed outside the formula stays outside
        while (t.endsWith(')') && count(t, ')') > count(t, '(')) t = s.slice(start, --end);
        while (t.startsWith('(') && count(t, '(') > count(t, ')')) t = s.slice(++start, end);
      };
      trim();
      trim();
      if (t.trim()) {
        if (start > pos) out.push({ text: s.slice(pos, start) });
        out.push({ text: t, tex: escapePercent(t) });
        pos = end;
      }
    }
    a = b + 1;
  }
  if (pos < s.length) out.push({ text: s.slice(pos) });
  return out;
}

/**
 * Is this whole line a formula (then it is set as a display formula)? With `continuation` a line
 * without TeX commands also counts (the "x - y = 1" after a line ending in \\).
 */
export function isTexLine(line: string, continuation = false): boolean {
  const t = line.trim().replace(/(?<!\\)[.,;:]$/, '');
  if (!t || !(continuation || /[\\_^]/.test(t))) return false;
  const ks = chunks(t).map((c) => c.k);
  return ks.every((k) => k !== 'text') && (continuation || ks.includes('tex'));
}

/** a whole-line formula, ready for the maths layout */
export function lineTex(lines: string[]): string {
  const body = lines.map((l) => l.trim()).join('\n');
  return escapePercent(body.replace(/(?<!\\)[.,;:]$/, ''));
}
