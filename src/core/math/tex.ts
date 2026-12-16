// A small LaTeX maths parser for what Claude writes: fractions, roots, powers/indices,
// sums/integrals/limits, \left…\right, cases/aligned/matrix/array environments,
// accents, \text, \boxed, \ce{} chemistry. Produces a tree for mathlayout.ts.
import { chemToTex } from '../text/parse';

export type Cls = 'ord' | 'bin' | 'rel' | 'open' | 'close' | 'punct' | 'op' | 'inner';

export type MNode =
  | { t: 'sym'; ch: string; cls: Cls; scale?: number }
  | { t: 'text'; s: string }
  | { t: 'fn'; name: string; limits: boolean }
  | { t: 'bigop'; ch: string; integral: boolean; limits: boolean }
  | { t: 'row'; items: MNode[] }
  | { t: 'frac'; num: MNode; den: MNode; bar: boolean; size?: 'd' | 't' }
  | { t: 'sqrt'; body: MNode; index?: MNode }
  | { t: 'scripts'; base: MNode; sup?: MNode; sub?: MNode }
  | { t: 'delim'; left: string; right: string; body: MNode }
  | { t: 'array'; env: string; rows: MNode[][]; align: string[]; vlines: number[]; hlines: number[] }
  | { t: 'accent'; kind: string; body: MNode }
  | { t: 'stack'; body: MNode; over?: MNode; under?: MNode }
  | { t: 'space'; w: number }
  | { t: 'phantom'; body: MNode }
  | { t: 'style'; display: boolean; body: MNode };

const sym = (ch: string, cls: Cls = 'ord', scale?: number): MNode => (scale ? { t: 'sym', ch, cls, scale } : { t: 'sym', ch, cls });

const SYMBOLS: Record<string, [string, Cls]> = {
  alpha: ['α', 'ord'], beta: ['β', 'ord'], gamma: ['γ', 'ord'], delta: ['δ', 'ord'], epsilon: ['ε', 'ord'], varepsilon: ['ε', 'ord'],
  zeta: ['ζ', 'ord'], eta: ['η', 'ord'], theta: ['θ', 'ord'], vartheta: ['θ', 'ord'], iota: ['ι', 'ord'], kappa: ['κ', 'ord'],
  lambda: ['λ', 'ord'], mu: ['μ', 'ord'], nu: ['ν', 'ord'], xi: ['ξ', 'ord'], omicron: ['ο', 'ord'], pi: ['π', 'ord'], varpi: ['π', 'ord'],
  rho: ['ρ', 'ord'], varrho: ['ρ', 'ord'], sigma: ['σ', 'ord'], varsigma: ['σ', 'ord'], tau: ['τ', 'ord'], upsilon: ['υ', 'ord'],
  phi: ['φ', 'ord'], varphi: ['φ', 'ord'], chi: ['χ', 'ord'], psi: ['ψ', 'ord'], omega: ['ω', 'ord'],
  Gamma: ['Γ', 'ord'], Delta: ['Δ', 'ord'], Theta: ['Θ', 'ord'], Lambda: ['Λ', 'ord'], Xi: ['Ξ', 'ord'], Pi: ['Π', 'ord'],
  Sigma: ['Σ', 'ord'], Upsilon: ['Υ', 'ord'], Phi: ['Φ', 'ord'], Psi: ['Ψ', 'ord'], Omega: ['Ω', 'ord'],
  cdot: ['·', 'bin'], times: ['×', 'bin'], div: ['÷', 'bin'], pm: ['±', 'bin'], mp: ['∓', 'bin'], ast: ['*', 'bin'], star: ['*', 'bin'],
  circ: ['∘', 'bin'], bullet: ['·', 'bin'], cup: ['∪', 'bin'], cap: ['∩', 'bin'], setminus: ['\\', 'bin'], wedge: ['∧', 'bin'],
  land: ['∧', 'bin'], vee: ['∨', 'bin'], lor: ['∨', 'bin'], oplus: ['⊕', 'bin'],
  le: ['≤', 'rel'], leq: ['≤', 'rel'], leqslant: ['≤', 'rel'], ge: ['≥', 'rel'], geq: ['≥', 'rel'], geqslant: ['≥', 'rel'],
  neq: ['≠', 'rel'], ne: ['≠', 'rel'], approx: ['≈', 'rel'], equiv: ['≡', 'rel'], sim: ['~', 'rel'], simeq: ['≈', 'rel'],
  cong: ['≅', 'rel'], propto: ['∝', 'rel'], ll: ['≪', 'rel'], gg: ['≫', 'rel'],
  to: ['→', 'rel'], rightarrow: ['→', 'rel'], longrightarrow: ['→', 'rel'], leftarrow: ['←', 'rel'], gets: ['←', 'rel'],
  leftrightarrow: ['↔', 'rel'], Rightarrow: ['⇒', 'rel'], Longrightarrow: ['⇒', 'rel'], implies: ['⇒', 'rel'],
  Leftarrow: ['⇐', 'rel'], Leftrightarrow: ['⇔', 'rel'], Longleftrightarrow: ['⇔', 'rel'], iff: ['⇔', 'rel'],
  rightleftharpoons: ['⇌', 'rel'], leftrightharpoons: ['⇌', 'rel'], mapsto: ['↦', 'rel'], uparrow: ['↑', 'rel'], downarrow: ['↓', 'rel'],
  in: ['∈', 'rel'], notin: ['∉', 'rel'], ni: ['∋', 'rel'], subset: ['⊂', 'rel'], subseteq: ['⊆', 'rel'], supset: ['⊃', 'rel'],
  supseteq: ['⊇', 'rel'], mid: ['|', 'rel'], parallel: ['∥', 'rel'], perp: ['⊥', 'rel'], vert: ['|', 'ord'], Vert: ['∥', 'ord'],
  infty: ['∞', 'ord'], partial: ['∂', 'ord'], nabla: ['∇', 'ord'], forall: ['∀', 'ord'], exists: ['∃', 'ord'],
  emptyset: ['∅', 'ord'], varnothing: ['∅', 'ord'], angle: ['∠', 'ord'], triangle: ['Δ', 'ord'], degree: ['°', 'ord'],
  prime: ['′', 'ord'], ldots: ['…', 'inner'], dots: ['…', 'inner'], cdots: ['⋯', 'inner'], vdots: ['⋮', 'ord'], ddots: ['⋯', 'ord'],
  hbar: ['ħ', 'ord'], ell: ['l', 'ord'], Re: ['Re', 'ord'], Im: ['Im', 'ord'], neg: ['¬', 'ord'], lnot: ['¬', 'ord'],
  langle: ['⟨', 'open'], rangle: ['⟩', 'close'], lbrace: ['{', 'open'], rbrace: ['}', 'close'], lbrack: ['[', 'open'], rbrack: [']', 'close'],
  lceil: ['⌈', 'open'], rceil: ['⌉', 'close'], lfloor: ['⌊', 'open'], rfloor: ['⌋', 'close'], colon: [':', 'punct'],
  '{': ['{', 'open'], '}': ['}', 'close'], '%': ['%', 'ord'], '&': ['&', 'ord'], '#': ['#', 'ord'], $: ['$', 'ord'], _: ['_', 'ord'],
  '|': ['∥', 'ord'], euro: ['€', 'ord'],
};

const BIG_OPS: Record<string, [string, boolean]> = {
  sum: ['∑', false], prod: ['∏', false], coprod: ['∐', false], bigcup: ['∪', false], bigcap: ['∩', false],
  int: ['∫', true], iint: ['∬', true], iiint: ['∭', true], oint: ['∮', true],
};

const LIMIT_FNS = new Set(['lim', 'max', 'min', 'sup', 'inf', 'limsup', 'liminf', 'det', 'gcd', 'Pr', 'argmax', 'argmin']);
const FNS = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'coth',
  'log', 'ln', 'lg', 'exp', 'dim', 'ker', 'deg', 'arg', 'sgn', 'mod', 'bmod', 'hom']);

// in x-heights (1 em is about 2.3 x-heights)
const SPACES: Record<string, number> = { ',': 0.38, ':': 0.5, '>': 0.5, ';': 0.62, '!': -0.25, ' ': 0.75, quad: 2.3, qquad: 4.6, enspace: 1.15, thinspace: 0.38, medspace: 0.5, thickspace: 0.62 };

const BIG_SIZES: Record<string, number> = { big: 1.25, Big: 1.6, bigg: 2.0, Bigg: 2.4 };

const ACCENTS = new Set(['vec', 'bar', 'overline', 'hat', 'widehat', 'dot', 'ddot', 'tilde', 'widetilde', 'underline',
  'overrightarrow', 'overleftarrow', 'boxed', 'cancel', 'bcancel', 'xcancel', 'overbrace', 'underbrace', 'check', 'breve', 'mathring']);

const MATRIX_DELIMS: Record<string, [string, string]> = {
  pmatrix: ['(', ')'], bmatrix: ['[', ']'], Bmatrix: ['{', '}'], vmatrix: ['|', '|'], Vmatrix: ['∥', '∥'], smallmatrix: ['', ''], matrix: ['', ''],
};

type Tok = ({ k: 'cmd'; v: string } | { k: 'ch'; v: string } | { k: 'open' } | { k: 'close' } | { k: 'sup' } | { k: 'sub' } | { k: 'amp' } | { k: 'nl' }) & {
  /** offsets in the source (to read \text{} arguments with their spaces) */
  s: number;
  e: number;
};

function tokenize(s: string): Tok[] {
  const out: Tok[] = [];
  const push = (t: { k: Tok['k']; v?: string }, start: number, end: number) => out.push({ ...t, s: start, e: end } as Tok);
  for (let i = 0; i < s.length; ) {
    const c = s[i];
    if (c === '\\') {
      if (s[i + 1] === '\\') {
        push({ k: 'nl' }, i, i + 2);
        i += 2;
        // optional spacing argument after \\ like \\[4pt]
        const m = /^\s*\[[^\]]*\]/.exec(s.slice(i));
        if (m) i += m[0].length;
        continue;
      }
      const m = /^\\([A-Za-z]+|.)/.exec(s.slice(i));
      if (!m) {
        i++;
        continue;
      }
      push({ k: 'cmd', v: m[1] }, i, i + m[0].length);
      i += m[0].length;
      // a command name swallows the spaces after it
      if (/[A-Za-z]/.test(m[1])) while (s[i] === ' ') i++;
      continue;
    }
    if (c === '{') push({ k: 'open' }, i, i + 1);
    else if (c === '}') push({ k: 'close' }, i, i + 1);
    else if (c === '^') push({ k: 'sup' }, i, i + 1);
    else if (c === '_') push({ k: 'sub' }, i, i + 1);
    else if (c === '&') push({ k: 'amp' }, i, i + 1);
    else if (c === '%') {
      // TeX comment
      while (i < s.length && s[i] !== '\n') i++;
      continue;
    } else if (!/\s/.test(c)) push({ k: 'ch', v: c }, i, i + 1);
    i++;
  }
  return out;
}

class Parser {
  i = 0;
  constructor(
    private toks: Tok[],
    private src: string,
  ) {}

  peek() {
    return this.toks[this.i];
  }

  /** a row of atoms until '}', '&', '\\', \end, \right or the end */
  row(stop: (t: Tok) => boolean = () => false): MNode {
    const items: MNode[] = [];
    while (this.i < this.toks.length) {
      const t = this.peek();
      if (t.k === 'close' || t.k === 'amp' || t.k === 'nl' || stop(t)) break;
      if (t.k === 'cmd' && (t.v === 'end' || t.v === 'right' || t.v === 'middle')) break;
      if (t.k === 'cmd' && (t.v === 'displaystyle' || t.v === 'textstyle')) {
        this.i++;
        items.push({ t: 'style', display: t.v === 'displaystyle', body: this.row(stop) });
        break;
      }
      const a = this.atom();
      if (!a) continue;
      items.push(this.scripts(a));
    }
    return items.length === 1 ? items[0] : { t: 'row', items };
  }

  private scripts(base: MNode): MNode {
    let sup: MNode | undefined, sub: MNode | undefined;
    for (;;) {
      const t = this.peek();
      if (!t) break;
      if (t.k === 'sup') {
        this.i++;
        sup = this.arg();
      } else if (t.k === 'sub') {
        this.i++;
        sub = this.arg();
      } else if (t.k === 'ch' && t.v === "'") {
        // f'(x): primes as superscript
        let n = 0;
        while (this.peek()?.k === 'ch' && (this.peek() as { v: string }).v === "'") {
          this.i++;
          n++;
        }
        sup = { t: 'row', items: [...(sup ? [sup] : []), ...Array.from({ length: n }, () => sym('′'))] };
      } else if (t.k === 'cmd' && (t.v === 'limits' || t.v === 'nolimits')) {
        this.i++;
        if (base.t === 'bigop' || base.t === 'fn') base = { ...base, limits: t.v === 'limits' };
      } else break;
    }
    return sup || sub ? { t: 'scripts', base, sup, sub } : base;
  }

  /** one argument: {group} or a single token */
  arg(): MNode {
    const t = this.peek();
    if (!t) return { t: 'row', items: [] };
    if (t.k === 'open') {
      this.i++;
      const r = this.row();
      this.expect('close');
      return r;
    }
    const a = this.atom();
    return a ?? { t: 'row', items: [] };
  }

  /** source text of a {group} with its spaces (for \text, \ce, \begin{name}) */
  rawArg(): string {
    const first = this.peek();
    if (!first) return '';
    if (first.k !== 'open') {
      this.i++;
      return 'v' in first ? first.v : '';
    }
    let depth = 0;
    for (; this.i < this.toks.length; this.i++) {
      const t = this.toks[this.i];
      if (t.k === 'open') depth++;
      else if (t.k === 'close' && --depth === 0) {
        this.i++;
        return this.src.slice(first.e, t.s);
      }
    }
    return this.src.slice(first.e);
  }

  textArg(): string {
    return this.rawArg().replace(/\\[ ,;:]/g, ' ').replace(/~/g, ' ').replace(/\\([{}%&#$_])/g, '$1');
  }

  optArg(): MNode | undefined {
    const t = this.peek();
    if (t?.k !== 'ch' || t.v !== '[') return undefined;
    this.i++;
    const r = this.row((x) => x.k === 'ch' && x.v === ']');
    if (this.peek()?.k === 'ch') this.i++;
    return r;
  }

  expect(k: Tok['k']) {
    if (this.peek()?.k === k) this.i++;
  }

  delimToken(): string {
    const t = this.toks[this.i++];
    if (!t) return '';
    if (t.k === 'ch') return t.v === '.' ? '' : t.v;
    if (t.k === 'cmd') {
      if (t.v === '{' || t.v === 'lbrace') return '{';
      if (t.v === '}' || t.v === 'rbrace') return '}';
      if (t.v === '|' || t.v === 'Vert') return '∥';
      if (t.v === 'vert') return '|';
      return SYMBOLS[t.v]?.[0] ?? '';
    }
    return '';
  }

  atom(): MNode | null {
    const t = this.toks[this.i++];
    if (!t) return null;
    switch (t.k) {
      case 'open': {
        const r = this.row();
        this.expect('close');
        return r;
      }
      case 'sup':
      case 'sub':
        // script without base
        this.i--;
        return { t: 'row', items: [] };
      case 'ch':
        return charNode(t.v);
      case 'cmd':
        return this.command(t.v);
      default:
        return null;
    }
  }

  command(name: string): MNode | null {
    if (name in SPACES) return { t: 'space', w: SPACES[name] };
    if (name === 'frac' || name === 'dfrac' || name === 'tfrac' || name === 'cfrac') {
      const num = this.arg();
      const den = this.arg();
      return { t: 'frac', num, den, bar: true, size: name === 'dfrac' || name === 'cfrac' ? 'd' : name === 'tfrac' ? 't' : undefined };
    }
    if (name === 'binom' || name === 'dbinom' || name === 'tbinom' || name === 'choose') {
      const num = this.arg();
      const den = this.arg();
      return { t: 'delim', left: '(', right: ')', body: { t: 'frac', num, den, bar: false } };
    }
    if (name === 'sqrt') {
      const index = this.optArg();
      return { t: 'sqrt', body: this.arg(), index };
    }
    if (name in BIG_OPS) {
      const [ch, integral] = BIG_OPS[name];
      return { t: 'bigop', ch, integral, limits: !integral };
    }
    if (LIMIT_FNS.has(name)) return { t: 'fn', name, limits: true };
    if (FNS.has(name)) return { t: 'fn', name: name === 'bmod' ? 'mod' : name, limits: false };
    if (name === 'operatorname' || name === 'operatorname*') return { t: 'fn', name: this.textArg(), limits: false };
    if (['text', 'textrm', 'textnormal', 'textbf', 'textit', 'textsf', 'texttt', 'mbox', 'mathrm', 'mathsf', 'mathtt', 'textup', 'emph'].includes(name)) {
      const s = this.textArg();
      // \mathrm{d}x and \text{ m/s }: plain upright text
      return { t: 'text', s };
    }
    if (name === 'mathbb' || name === 'Bbb') {
      const s = this.textArg().trim();
      const map: Record<string, string> = { R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ', P: 'ℙ' };
      return sym(map[s] ?? s);
    }
    if (['mathbf', 'mathit', 'mathcal', 'mathscr', 'mathfrak', 'boldsymbol', 'bm', 'pmb', 'mathnormal'].includes(name)) return this.arg();
    if (name === 'left') {
      const left = this.delimToken();
      const body = this.row();
      let right = '';
      if (this.peek()?.k === 'cmd' && (this.peek() as { v: string }).v === 'right') {
        this.i++;
        right = this.delimToken();
      }
      return { t: 'delim', left, right, body };
    }
    if (name === 'right' || name === 'middle') {
      this.delimToken();
      return null;
    }
    if (name in BIG_SIZES || /^(big|Big|bigg|Bigg)[lrm]$/.test(name)) {
      const ch = this.delimToken();
      const cls: Cls = /[([{⟨⌈⌊]/.test(ch) ? 'open' : /[)\]}⟩⌉⌋]/.test(ch) ? 'close' : 'ord';
      return ch ? sym(ch, cls, BIG_SIZES[name.replace(/[lrm]$/, '')] ?? 1.25) : null;
    }
    if (name === 'begin') return this.environment(this.rawArg().trim());
    if (ACCENTS.has(name)) return { t: 'accent', kind: name, body: this.arg() };
    if (name === 'overset' || name === 'stackrel') {
      const over = this.arg();
      return { t: 'stack', over, body: this.arg() };
    }
    if (name === 'underset') {
      const under = this.arg();
      return { t: 'stack', under, body: this.arg() };
    }
    if (/^x(right|left|Right|Left|leftright)arrow$/.test(name) || name === 'xrightleftharpoons') {
      const under = this.optArg();
      const over = this.arg();
      const ch = name === 'xRightarrow' ? '⇒' : name === 'xLeftarrow' ? '⇐' : name === 'xleftarrow' ? '←' : name === 'xrightleftharpoons' ? '⇌' : '→';
      return { t: 'stack', body: sym(ch, 'rel', 1.4), over, under };
    }
    if (name === 'not') {
      const next = this.atom();
      if (next?.t === 'sym') {
        const neg: Record<string, string> = { '=': '≠', '∈': '∉', '⊂': '⊄', '<': '≮', '>': '≯' };
        return sym(neg[next.ch] ?? next.ch, 'rel');
      }
      return next;
    }
    if (name === 'ce' || name === 'pu') {
      const raw = this.rawArg();
      if (name === 'pu') return { t: 'text', s: raw };
      return parseTex(chemToTex(raw)).node;
    }
    if (name === 'color') {
      this.rawArg();
      return null;
    }
    if (name === 'textcolor' || name === 'colorbox') {
      this.rawArg();
      return this.arg();
    }
    if (name === 'phantom' || name === 'hphantom' || name === 'vphantom') return { t: 'phantom', body: this.arg() };
    if (name === 'tag' || name === 'label' || name === 'notag' || name === 'nonumber') {
      if (name === 'tag' || name === 'label') this.rawArg();
      return null;
    }
    if (name === 'hline' || name === 'cline' || name === 'centering') {
      if (name === 'cline') this.rawArg();
      return null;
    }
    if (name in SYMBOLS) {
      const [ch, cls] = SYMBOLS[name];
      return sym(ch, cls);
    }
    if (name.length === 1) return charNode(name);
    // unknown command: write its name so nothing silently disappears
    return { t: 'text', s: name };
  }

  environment(env: string): MNode {
    const name = env.replace(/\*$/, '');
    let align: string[] = [];
    const vlines: number[] = [];
    if (name === 'array' || name === 'tabular' || name === 'alignat' || name === 'alignedat') {
      const spec = this.rawArg();
      if (name === 'array' || name === 'tabular') {
        let col = 0;
        for (const ch of spec.replace(/@\{[^}]*\}|p\{[^}]*\}/g, 'l')) {
          if (ch === '|') vlines.push(col);
          else if ('lcr'.includes(ch)) {
            align.push(ch);
            col++;
          }
        }
      }
    }
    const rows: MNode[][] = [];
    const hlines: number[] = [];
    let cells: MNode[] = [];
    for (;;) {
      // \hline before a row
      while (this.peek()?.k === 'cmd' && ['hline', 'toprule', 'midrule', 'bottomrule'].includes((this.peek() as { v: string }).v)) {
        this.i++;
        hlines.push(rows.length);
      }
      const t = this.peek();
      if (!t) break;
      if (t.k === 'cmd' && t.v === 'end') {
        this.i++;
        this.rawArg();
        break;
      }
      cells.push(this.row());
      const n = this.peek();
      if (!n) {
        rows.push(cells);
        break;
      }
      if (n.k === 'amp') {
        this.i++;
        continue;
      }
      if (n.k === 'nl') {
        this.i++;
        rows.push(cells);
        cells = [];
        continue;
      }
      if (n.k === 'close') {
        this.i++;
        continue;
      }
      if (n.k === 'cmd' && n.v === 'end') {
        rows.push(cells);
        cells = [];
        continue;
      }
      // \right without \left etc.
      this.i++;
    }
    if (cells.length && !rows.includes(cells)) rows.push(cells);
    // drop a trailing empty row (from a final \\)
    while (rows.length && rows[rows.length - 1].every((c) => c.t === 'row' && c.items.length === 0)) rows.pop();
    const cols = Math.max(1, ...rows.map((r) => r.length));
    if (!align.length) {
      if (['aligned', 'align', 'eqnarray', 'split', 'alignat', 'alignedat', 'flalign'].includes(name)) align = Array.from({ length: cols }, (_, i) => (i % 2 ? 'l' : 'r'));
      else if (['cases', 'dcases', 'rcases'].includes(name)) align = Array.from({ length: cols }, () => 'l');
      else align = Array.from({ length: cols }, () => 'c');
    }
    const node: MNode = { t: 'array', env: name, rows, align, vlines, hlines };
    if (name in MATRIX_DELIMS && MATRIX_DELIMS[name][0]) {
      const [l, r] = MATRIX_DELIMS[name];
      return { t: 'delim', left: l, right: r, body: node };
    }
    if (name === 'cases' || name === 'dcases') return { t: 'delim', left: '{', right: '', body: node };
    if (name === 'rcases') return { t: 'delim', left: '', right: '}', body: node };
    return node;
  }

}

/** commands the parser handles itself (besides the symbol/function tables above) */
const STRUCTURE = new Set([
  'frac', 'dfrac', 'tfrac', 'cfrac', 'binom', 'dbinom', 'tbinom', 'choose', 'sqrt', 'operatorname',
  'text', 'textrm', 'textnormal', 'textbf', 'textit', 'textsf', 'texttt', 'mbox', 'mathrm', 'mathsf', 'mathtt', 'textup', 'emph',
  'mathbb', 'Bbb', 'mathbf', 'mathit', 'mathcal', 'mathscr', 'mathfrak', 'boldsymbol', 'bm', 'pmb', 'mathnormal',
  'left', 'right', 'middle', 'begin', 'end', 'overset', 'stackrel', 'underset', 'not', 'ce', 'pu', 'color', 'textcolor',
  'colorbox', 'phantom', 'hphantom', 'vphantom', 'tag', 'displaystyle', 'textstyle', 'limits', 'nolimits', 'lbrace', 'rbrace',
  'vert', 'Vert', 'xrightleftharpoons',
]);

/** Is \name a command the maths layout understands? (used to find formulas pasted without $…$) */
export function isTexCommand(name: string): boolean {
  return (
    name in SYMBOLS || name in BIG_OPS || LIMIT_FNS.has(name) || FNS.has(name) || (name in SPACES && name.length > 1) ||
    name in BIG_SIZES || /^(big|Big|bigg|Bigg)[lrm]$/.test(name) || ACCENTS.has(name) || STRUCTURE.has(name) ||
    /^x(right|left|Right|Left|leftright)arrow$/.test(name)
  );
}

function charNode(c: string): MNode {
  if ('+-*±∓·×÷'.includes(c)) return sym(c === '-' ? '−' : c === '*' ? '·' : c, 'bin');
  if ('=<>≤≥≠≈≡→←⇒⇔∈⊂'.includes(c)) return sym(c, 'rel');
  if (c === ':') return sym(':', 'rel');
  if ('([⟨'.includes(c)) return sym(c, 'open');
  if (')]⟩'.includes(c)) return sym(c, 'close');
  if (',;'.includes(c)) return sym(c, 'punct');
  if (c === '!') return sym('!', 'close');
  if (c === '~') return { t: 'space', w: 0.75 };
  return sym(c);
}

export interface ParsedTex {
  node: MNode;
  /** several top-level lines (\\) or alignment points (&) outside an environment */
  multiline: boolean;
}

/** Parses maths. Top-level "\\" and "&" (as in \[ a &= b \\ c &= d \]) become an aligned block. */
export function parseTex(tex: string): ParsedTex {
  const toks = tokenize(tex);
  const p = new Parser(toks, tex);
  const lines: MNode[][] = [];
  let cells: MNode[] = [];
  let multiline = false;
  while (p.i < toks.length) {
    cells.push(p.row());
    const t = p.peek();
    if (!t) break;
    p.i++;
    if (t.k === 'amp') {
      multiline = true;
      continue;
    }
    if (t.k === 'nl') {
      multiline = true;
      lines.push(cells);
      cells = [];
      continue;
    }
    // stray '}' or \end: skip
  }
  if (cells.length) lines.push(cells);
  if (!multiline) {
    const items = lines.flat();
    return { node: items.length === 1 ? items[0] : { t: 'row', items }, multiline: false };
  }
  const cols = Math.max(...lines.map((l) => l.length));
  return {
    node: { t: 'array', env: cols > 1 ? 'aligned' : 'gather', rows: lines, align: Array.from({ length: cols }, (_, i) => (cols > 1 ? (i % 2 ? 'l' : 'r') : 'c')), vlines: [], hlines: [] },
    multiline: true,
  };
}
