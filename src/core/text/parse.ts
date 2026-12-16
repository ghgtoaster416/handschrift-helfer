// Pasted text (Claude/ChatGPT Markdown) -> blocks of styled runs.
import { isTexLine, lineTex, splitNakedTex } from './nakedtex';

export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  /** editor marks */
  highlight?: boolean;
  underline?: boolean;
  box?: boolean;
  /** vertical script position from TeX: 1 = superscript, -1 = subscript */
  script?: 1 | -1;
  /** a formula written with the 2D maths layout ($…$); `text` then holds a linear stand-in */
  math?: { tex: string; display?: boolean };
}

export type CellAlign = 'l' | 'c' | 'r';

/** one topic of a mind map */
export interface MindNode {
  runs: Run[];
  children: MindNode[];
}

export type Block =
  | { type: 'heading'; level: number; runs: Run[] }
  | { type: 'paragraph'; runs: Run[] }
  | { type: 'item'; ordered: boolean; marker: string; level: number; runs: Run[] }
  | { type: 'table'; rows: Run[][][]; align?: (CellAlign | undefined)[] }
  | { type: 'math'; tex: string }
  | { type: 'code'; lines: string[] }
  | { type: 'mindmap'; root: MindNode }
  | { type: 'rule' }
  | { type: 'blank' };

// ---------------------------------------------------------------- cleanup

const EMOJI = /(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u{1F3FB}-\u{1F3FF}]|‍|️|⃣)/gu;

export function removeEmojis(s: string): string {
  // collapse gaps left by removed emojis, but keep indentation (nested lists, mind maps)
  return s.replace(EMOJI, '').replace(/[ \t]+$/gm, '').replace(/(\S) {2,}/g, '$1 ');
}

/** text outside ``` blocks (mind maps and code stay as they are) */
const outsideFences = (s: string, fn: (part: string) => string) =>
  s.split(/(^```[^\n]*\n[\s\S]*?^```[ \t]*$)/m).map((part, i) => (i % 2 ? part : fn(part))).join('');

/** "KI-Formatierung entfernen": plain text without Markdown syntax and emojis. */
export function stripAiFormatting(s: string): string {
  return outsideFences(s, (t) =>
    removeEmojis(t)
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1$2')
      .replace(/^\s*[*+•]\s+/gm, '- ')
      .replace(/^---+$/gm, '')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'),
  );
}

export function countAiFormatting(s: string): number {
  let n = 0;
  outsideFences(s, (t) => {
    n += (t.match(/\*\*|^#{1,6}\s|`|^---+$/gm)?.length ?? 0) + (t.match(EMOJI)?.length ?? 0);
    return t;
  });
  return n;
}

// ---------------------------------------------------------------- TeX (linear fallback)

const TEX_SYMBOLS: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η',
  theta: 'θ', vartheta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π',
  rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  cdot: '·', times: '×', div: '÷', pm: '±', mp: '∓', le: '≤', leq: '≤', ge: '≥', geq: '≥', neq: '≠', ne: '≠',
  approx: '≈', equiv: '≡', sim: '~', infty: '∞', partial: '∂', nabla: '∇', sum: 'Σ', prod: 'Π', int: '∫',
  rightarrow: '→', to: '→', leftarrow: '←', Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔',
  leftrightarrow: '↔', rightleftharpoons: '⇌', uparrow: '↑', downarrow: '↓', implies: '⇒', iff: '⇔',
  in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆', cup: '∪', cap: '∩', emptyset: '∅', varnothing: '∅',
  forall: '∀', exists: '∃', degree: '°', circ: '°', ldots: '…', dots: '…', cdots: '…', quad: '  ', qquad: '    ',
  mathbb: '', mathrm: '', text: '', textbf: '', mathbf: '', operatorname: '', left: '', right: '', displaystyle: '',
  lim: 'lim', sin: 'sin', cos: 'cos', tan: 'tan', log: 'log', ln: 'ln', exp: 'exp', min: 'min', max: 'max',
  ',': ' ', ';': ' ', '!': '', '\\': ' ', '{': '{', '}': '}', '%': '%', '&': '&', _: '_', '#': '#',
};
const BLACKBOARD: Record<string, string> = { R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ' };

/** Converts TeX to linear runs (with super/subscripts). Real 2D math layout comes later. */
export function texToRuns(tex: string, base: Omit<Run, 'text'> = {}): Run[] {
  const runs: Run[] = [];
  const push = (text: string, script?: 1 | -1) => {
    if (!text) return;
    const last = runs[runs.length - 1];
    if (last && last.script === script) last.text += text;
    else runs.push({ ...base, text, script });
  };
  let i = 0;
  const readGroup = (): string => {
    // returns the raw TeX of the next group or single token
    while (tex[i] === ' ') i++;
    if (tex[i] === '{') {
      let depth = 0;
      const start = i;
      for (; i < tex.length; i++) {
        if (tex[i] === '{') depth++;
        else if (tex[i] === '}' && --depth === 0) {
          i++;
          return tex.slice(start + 1, i - 1);
        }
      }
      return tex.slice(start + 1);
    }
    if (tex[i] === '\\') {
      const m = /^\\([A-Za-z]+|.)/.exec(tex.slice(i));
      i += m ? m[0].length : 1;
      return m ? m[0] : '';
    }
    return tex[i++] ?? '';
  };
  const linear = (t: string) => texToRuns(t).map((r) => r.text).join('');
  const emit = (t: string, script?: 1 | -1) => {
    for (const r of texToRuns(t)) push(r.text, (script ?? r.script) as 1 | -1 | undefined);
  };
  while (i < tex.length) {
    const c = tex[i];
    if (c === '\\') {
      const m = /^\\([A-Za-z]+|.)/.exec(tex.slice(i))!;
      const name = m[1];
      i += m[0].length;
      if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
        const a = readGroup();
        const b = readGroup();
        const wrap = (s: string) => (s.length > 1 && /[+\-−·× ]/.test(s) ? `(${s})` : s);
        push(`${wrap(linear(a))}/${wrap(linear(b))}`);
      } else if (name === 'sqrt') {
        push('√');
        const g = linear(readGroup());
        push(g.length > 1 ? `(${g})` : g);
      } else if (name === 'mathbb') {
        const g = readGroup();
        push(BLACKBOARD[g] ?? g);
      } else if (name === 'text' || name === 'mathrm' || name === 'textbf' || name === 'mathbf' || name === 'operatorname') {
        push(readGroup());
      } else if (name === 'ce') {
        emit(chemToTex(readGroup()));
      } else if (name === 'vec' || name === 'overline' || name === 'hat' || name === 'bar') {
        emit(readGroup());
      } else if (name in TEX_SYMBOLS) {
        push(TEX_SYMBOLS[name]);
      } else push(name);
    } else if (c === '^' || c === '_') {
      i++;
      const g = readGroup();
      emit(g, c === '^' ? 1 : -1);
    } else if (c === '{' || c === '}') {
      i++;
    } else if (c === '-') {
      i++;
      push('−');
    } else {
      push(c);
      i++;
    }
  }
  return runs.map((r) => ({ ...r, text: r.text.replace(/−/g, '-').replace(/ {2,}/g, ' ') }));
}

/** mhchem-lite: \ce{H2O -> H2 + O2} to TeX. */
export function chemToTex(s: string): string {
  return s
    .replace(/<=>/g, ' \\rightleftharpoons ')
    .replace(/->/g, ' \\rightarrow ')
    .replace(/([A-Za-z)\]])(\d+)/g, '$1_{$2}')
    .replace(/\^(\d*[+-])/g, '^{$1}')
    .replace(/([A-Za-z)\]])([+-])(?=\s|$)/g, '$1^{$2}');
}

// ---------------------------------------------------------------- inline Markdown

export function parseInline(s: string): Run[] {
  const runs: Run[] = [];
  const st = { bold: false, italic: false, highlight: false, underline: false, box: false };
  let buf = '';
  const math = (tex: string, display?: boolean): Run => ({ ...pick(st), text: texToRuns(tex).map((r) => r.text).join(''), math: { tex, display } });
  const flush = () => {
    // formulas pasted without $…$ inside the text become maths too
    for (const p of buf ? splitNakedTex(buf) : []) runs.push(p.tex ? math(p.tex) : { text: p.text, ...pick(st) });
    buf = '';
  };
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    let m: RegExpExecArray | null;
    if (rest.startsWith('**')) {
      flush();
      st.bold = !st.bold;
      i += 2;
    } else if (rest.startsWith('==')) {
      flush();
      st.highlight = !st.highlight;
      i += 2;
    } else if (rest.startsWith('__')) {
      flush();
      st.underline = !st.underline;
      i += 2;
    } else if (rest.startsWith('[[')) {
      flush();
      st.box = true;
      i += 2;
    } else if (rest.startsWith(']]') && st.box) {
      flush();
      st.box = false;
      i += 2;
    } else if ((m = /^\$\$(.+?)\$\$/.exec(rest)) || (m = /^\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)/.exec(rest)) || (m = /^\\\((.+?)\\\)/.exec(rest)) || (m = /^\\\[(.+?)\\\]/.exec(rest))) {
      flush();
      runs.push(math(m[1].trim(), m[0].startsWith('$$') || m[0].startsWith('\\[')));
      i += m[0].length;
    } else if ((m = /^`([^`]+)`/.exec(rest))) {
      flush();
      runs.push({ text: m[1], ...pick(st) });
      i += m[0].length;
    } else if ((m = /^\[([^\]]+)\]\(([^)]+)\)/.exec(rest))) {
      buf += m[1];
      i += m[0].length;
    } else if (rest[0] === '*' && /\S/.test(rest[1] ?? '') && (st.italic || /\*\S/.test(rest))) {
      flush();
      st.italic = !st.italic;
      i += 1;
    } else {
      buf += rest[0];
      i += 1;
    }
  }
  flush();
  return runs;
}

function pick(st: { bold: boolean; italic: boolean; highlight: boolean; underline: boolean; box: boolean }): Omit<Run, 'text'> {
  const r: Omit<Run, 'text'> = {};
  if (st.bold) r.bold = true;
  if (st.italic) r.italic = true;
  if (st.highlight) r.highlight = true;
  if (st.underline) r.underline = true;
  if (st.box) r.box = true;
  return r;
}

// ---------------------------------------------------------------- blocks

const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function columnAlign(sep: string): (CellAlign | undefined)[] {
  return splitRow(sep).map((c) => (c.startsWith(':') && c.endsWith(':') ? 'c' : c.endsWith(':') ? 'r' : c.startsWith(':') ? 'l' : undefined));
}

/** cells of a Markdown table row; a | inside $…$ (|x|) or written as \\| stays in the cell */
function splitRow(line: string): string[] {
  let t = line.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1);
  const cells: string[] = [];
  let cur = '';
  let inMath = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (ch === '\\' && t[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (ch === '$') {
      inMath = !inMath;
      cur += ch;
    } else if (ch === '|' && !inMath) {
      cells.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

export function parseBlocks(input: string, opts: { removeEmojis?: boolean } = {}): Block[] {
  let text = input.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/ /g, ' ');
  if (opts.removeEmojis !== false) text = removeEmojis(text);
  const lines = text.split('\n');
  const blocks: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    let m: RegExpExecArray | null;
    if (!t) {
      if (blocks.length && blocks[blocks.length - 1].type !== 'blank') blocks.push({ type: 'blank' });
      continue;
    }
    if (t.startsWith('```')) {
      const lang = t.slice(3).trim().toLowerCase();
      const code: string[] = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith('```'); i++) code.push(lines[i]);
      const isMap = lang === 'mindmap' || ((lang === 'mermaid' || lang === '') && code.find((l) => l.trim())?.trim() === 'mindmap');
      const root = isMap ? parseMindmap(code) : null;
      blocks.push(root ? { type: 'mindmap', root } : { type: 'code', lines: code });
      continue;
    }
    if (t.startsWith('$$') || t.startsWith('\\[')) {
      const close = t.startsWith('$$') ? '$$' : '\\]';
      const first = t.slice(2);
      const inLine = first.indexOf(close);
      // closing on a later line (and that line exists); "$$x$$ und weiter" stays a paragraph
      const end = inLine >= 0 ? i : lines.findIndex((l, j) => j > i && l.trim().endsWith(close));
      if (end === i && inLine === first.trimEnd().length - 2) {
        const body = first.trimEnd().slice(0, -2).trim();
        if (body) blocks.push({ type: 'math', tex: body });
        continue;
      }
      if (end > i) {
        let body = first;
        for (i++; i < end; i++) body += '\n' + lines[i].trim();
        body += '\n' + lines[end].trim().slice(0, -2);
        if (body.trim()) blocks.push({ type: 'math', tex: body.trim() });
        continue;
      }
    }
    // a bare \begin{aligned} … \end{aligned} (or cases, matrix …) without $$ around it
    if (/^\\begin\{[A-Za-z*]+\}/.test(t)) {
      let body = '';
      let depth = 0;
      for (; i < lines.length; i++) {
        const l = lines[i].trim();
        body += (body ? '\n' : '') + l;
        depth += (l.match(/\\begin\{/g)?.length ?? 0) - (l.match(/\\end\{/g)?.length ?? 0);
        if (depth <= 0) break;
      }
      blocks.push({ type: 'math', tex: body });
      continue;
    }
    if ((m = /^(#{1,6})\s+(.*)$/.exec(t))) {
      blocks.push({ type: 'heading', level: m[1].length, runs: parseInline(m[2].replace(/\s*#+$/, '')) });
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) {
      blocks.push({ type: 'rule' });
      continue;
    }
    if (t.includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
      // <br> inside a cell starts a new line in that cell
      const cells = (l: string) => splitRow(l).map((x) => parseInline(x.replace(/\s*<br\s*\/?>\s*/gi, '\n')));
      const rows: Run[][][] = [cells(t)];
      const align = columnAlign(lines[i + 1]);
      for (i += 2; i < lines.length && lines[i].includes('|') && lines[i].trim(); i++) rows.push(cells(lines[i]));
      i--;
      blocks.push({ type: 'table', rows, align: align.some(Boolean) ? align : undefined });
      continue;
    }
    const indent = line.length - line.trimStart().length;
    const level = Math.min(3, Math.floor(indent / 2));
    if ((m = /^[-*+•–]\s+(.*)$/.exec(t))) {
      blocks.push({ type: 'item', ordered: false, marker: '', level, runs: parseInline(m[1]) });
      continue;
    }
    if ((m = /^(\d{1,3}|[a-z])([.)])\s+(.*)$/.exec(t))) {
      blocks.push({ type: 'item', ordered: true, marker: m[1] + m[2], level, runs: parseInline(m[3]) });
      continue;
    }
    if (t.startsWith('>')) {
      blocks.push({ type: 'paragraph', runs: parseInline(t.replace(/^>\s?/, '')) });
      continue;
    }
    // a line that is one formula without $$ around it (lines ending in \\ continue it)
    if (isTexLine(t)) {
      const body = [t];
      while (/\\\\\s*$/.test(lines[i]) && i + 1 < lines.length && isTexLine(lines[i + 1], true)) body.push(lines[++i]);
      blocks.push({ type: 'math', tex: lineTex(body) });
      continue;
    }
    blocks.push({ type: 'paragraph', runs: parseInline(t) });
  }
  while (blocks.length && blocks[blocks.length - 1].type === 'blank') blocks.pop();
  return blocks;
}

/**
 * A mind map written as an indented list (first line = main topic) or in Mermaid's
 * `mindmap` syntax (root((Thema)), node[Text], …).
 */
export function parseMindmap(lines: string[]): MindNode | null {
  const items: { indent: number; text: string }[] = [];
  for (const l of lines) {
    const t = l.replace(/\t/g, '    ').trim();
    if (!t || t === 'mindmap' || t.startsWith('::') || t.startsWith('%%')) continue;
    const indent = l.replace(/\t/g, '    ').length - l.replace(/\t/g, '    ').trimStart().length;
    let text = t.replace(/^([-*+•–]|\d+[.)])\s+/, '');
    const m = /^[^\s()[\]{}]*(\(\(|\)\)|\{\{|\(|\[|\))(.+?)(\)\)|\(\(|\}\}|\)|\]|\()$/.exec(text);
    if (m && m[2].trim()) text = m[2].trim();
    text = text.replace(/^"(.*)"$/, '$1').replace(/^`(.*)`$/, '$1');
    if (text) items.push({ indent, text });
  }
  if (!items.length) return null;
  const root: MindNode = { runs: parseInline(items[0].text), children: [] };
  const stack: { indent: number; node: MindNode }[] = [{ indent: items[0].indent, node: root }];
  for (const it of items.slice(1)) {
    const node: MindNode = { runs: parseInline(it.text), children: [] };
    while (stack.length > 1 && stack[stack.length - 1].indent >= it.indent) stack.pop();
    stack[stack.length - 1].node.children.push(node);
    stack.push({ indent: it.indent, node });
  }
  return root;
}

export function documentTitle(blocks: Block[]): string {
  for (const b of blocks) {
    if (b.type === 'heading' || b.type === 'paragraph' || b.type === 'item' || b.type === 'mindmap') {
      const t = (b.type === 'mindmap' ? b.root.runs : b.runs).map((r) => r.text).join('').trim();
      if (t) return t.slice(0, 80);
    }
  }
  return 'Handschrift';
}

/** A file name that works on iPad, Windows and in GoodNotes. */
export function safeFileName(title: string): string {
  return title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Handschrift';
}
