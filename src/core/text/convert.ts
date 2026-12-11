// "Als Tabelle" / "Als Mindmap": turns a pasted answer into a Markdown table or a
// ```mindmap block, guessing the structure from headings, lists and "Begriff: Erklärung".

interface Line {
  kind: 'h' | 'li' | 'p';
  /** heading level (1–6) or list indentation level */
  level: number;
  ordered: boolean;
  text: string;
}

const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

/** Markdown and emoji noise away, keeping $…$ formulas */
export function plain(s: string): string {
  return s
    .replace(/\*\*|__|==|\[\[|\]\]|`/g, '')
    .replace(/(^|\s)\*(\S[^*]*?)\*/g, '$1$2')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(?:\p{Extended_Pictographic}|️)/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function outline(text: string): Line[] {
  const out: Line[] = [];
  const lines = text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const t = raw.trim();
    if (!t || /^(-{3,}|\*{3,}|_{3,})$/.test(t) || t.startsWith('```')) continue;
    if (t.includes('|') && TABLE_SEP.test(lines[i + 1] ?? '')) {
      // an existing table: its rows become "first cell: other cells"
      for (i += 2; i < lines.length && lines[i].includes('|'); i++) {
        const cells = lines[i].trim().replace(/^\||\|$/g, '').split('|').map((x) => x.trim());
        out.push({ kind: 'li', level: 0, ordered: false, text: `${cells[0]}: ${cells.slice(1).join(', ')}` });
      }
      i--;
      continue;
    }
    let m: RegExpExecArray | null;
    if ((m = /^(#{1,6})\s+(.*)$/.exec(t))) out.push({ kind: 'h', level: m[1].length, ordered: false, text: plain(m[2]) });
    else if ((m = /^([-*+•–]|\d{1,3}[.)]|[a-z][.)])\s+(.*)$/.exec(t))) {
      const indent = raw.length - raw.trimStart().length;
      out.push({ kind: 'li', level: Math.floor(indent / 2), ordered: /\d|[a-z]/.test(m[1][0]), text: m[2].trim() });
    } else if ((m = /^\*\*([^*]+)\*\*:?$/.exec(t)) || (m = /^([^.!?:]{1,40}):$/.exec(t))) {
      // a bold line or "Vorteile:" on its own works like a small heading
      out.push({ kind: 'h', level: 7, ordered: false, text: plain(m[1]).replace(/:$/, '') });
    } else out.push({ kind: 'p', level: 0, ordered: false, text: t.replace(/^>\s?/, '') });
  }
  return out;
}

/** "**Begriff:** Erklärung", "Begriff: Erklärung", "Begriff – Erklärung" */
export function splitKV(t: string): { key: string; value: string } | null {
  let m = /^\*\*(.+?)\*\*\s*[:：]?\s*(?:[–—-]\s+)?(.*)$/.exec(t);
  if (m) {
    const key = plain(m[1]).replace(/[:：]$/, '').trim();
    const value = plain(m[2]);
    if (key && value) return { key, value };
  }
  const p = plain(t);
  m = /^([^:$]{1,45}?)\s*[:：]\s+(.+)$/.exec(p);
  if (m && m[1].split(/\s+/).length <= 6 && !/[.!?]$/.test(m[1])) return { key: m[1].trim(), value: m[2].trim() };
  m = /^([^$]{1,45}?)\s+[–—=]\s+(.+)$/.exec(p) ?? /^([^$]{1,30}?)\s+-\s+(.+)$/.exec(p);
  if (m && m[1].split(/\s+/).length <= 6) return { key: m[1].trim(), value: m[2].trim() };
  return null;
}

const cell = (s: string) => {
  // a | outside formulas would end the cell
  let out = '';
  let inMath = false;
  for (const ch of s) {
    if (ch === '$') inMath = !inMath;
    out += ch === '|' && !inMath ? '/' : ch;
  }
  return out.trim();
};

function markdownTable(rows: string[][]): string {
  const cols = Math.max(...rows.map((r) => r.length));
  const fill = (r: string[]) => Array.from({ length: cols }, (_, i) => cell(r[i] ?? ''));
  const [head, ...body] = rows.map(fill);
  return [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...body.map((r) => `| ${r.join(' | ')} |`)].join('\n');
}

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const DATE = /^(ca\.\s*)?(\d{1,2}\.\s*)?(\d{1,2}\.\s*)?\d{3,4}(\s*(v\.|n\.)\s*Chr\.?)?(\s*[–-]\s*\d{2,4})?$|^(Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)\b/i;
const NUMBER = /^[-+−≈~]?\s*\$?\d[\d.,\s]*\$?\s*\S{0,6}$/;

function kvHeader(pairs: { key: string; value: string }[]): [string, string] {
  if (pairs.filter((p) => DATE.test(p.key)).length >= pairs.length * 0.6) return ['Datum', 'Ereignis'];
  if (pairs.filter((p) => NUMBER.test(p.value)).length >= pairs.length * 0.6) return ['Größe', 'Wert'];
  const avgK = pairs.reduce((a, p) => a + words(p.key), 0) / pairs.length;
  const avgV = pairs.reduce((a, p) => a + words(p.value), 0) / pairs.length;
  if (avgK <= 3 && avgV <= 3) return ['Wort', 'Bedeutung'];
  return ['Begriff', 'Erklärung'];
}

interface Section {
  title: string;
  items: Line[];
}

/**
 * Text -> Markdown table. Tries, in this order: delimited data (tabs, semicolons),
 * sections that describe the same features (comparison table), sections with plain lists
 * (e.g. Vorteile | Nachteile), "Begriff: Erklärung" lists, numbered steps.
 */
export function toTable(text: string): string | null {
  const nonEmpty = text.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim());
  for (const sep of ['\t', ';']) {
    const counts = nonEmpty.map((l) => l.split(sep).length - 1);
    if (nonEmpty.length >= 2 && counts[0] > 0 && counts.every((c) => c === counts[0]))
      return markdownTable(nonEmpty.map((l) => l.split(sep).map((x) => plain(x))));
  }
  const lines = outline(text);
  if (!lines.length) return null;
  // a single top heading is the title, written above the table
  const heads = lines.filter((l) => l.kind === 'h');
  const minH = Math.min(...heads.map((h) => h.level));
  let title = '';
  let body = [...lines];
  if (heads.length && lines[0].kind === 'h' && heads.filter((h) => h.level === minH).length === 1 && (heads.length > 1 || lines.length > 1)) {
    title = lines[0].text;
    body = lines.slice(1);
  }
  // sentences before the structured part stay above the table
  const intro: string[] = [];
  while (body.length && body[0].kind === 'p' && !splitKV(body[0].text)) intro.push(body.shift()!.text);
  const out = (table: string) => [title && `## ${title}`, ...intro, table].filter(Boolean).join('\n\n');

  // sections: headings (or top-level list items) with entries below them
  const sections: Section[] = [];
  const sectionLevel = Math.min(...body.filter((l) => l.kind === 'h').map((l) => l.level));
  if (Number.isFinite(sectionLevel)) {
    for (const l of body) {
      if (l.kind === 'h' && l.level === sectionLevel) sections.push({ title: l.text, items: [] });
      else if (sections.length && l.kind !== 'h') sections[sections.length - 1].items.push(l);
    }
  } else {
    for (const l of body) {
      if (l.kind === 'li' && l.level === 0) sections.push({ title: plain(l.text).replace(/:$/, ''), items: [] });
      else if (sections.length && l.kind === 'li') sections[sections.length - 1].items.push(l);
    }
    if (!sections.some((s) => s.items.length)) sections.length = 0;
  }
  const filled = sections.filter((s) => s.items.length);
  if (filled.length >= 2) {
    const kv = filled.map((s) => s.items.map((i) => splitKV(i.text)));
    const keyed = kv.every((list) => list.filter(Boolean).length >= list.length * 0.6);
    if (keyed) {
      // the same features for several things -> comparison table
      const keys: string[] = [];
      for (const list of kv) for (const p of list) if (p && !keys.some((k) => k.toLowerCase() === p.key.toLowerCase())) keys.push(p.key);
      const shared = keys.filter((k) => kv.filter((list) => list.some((p) => p?.key.toLowerCase() === k.toLowerCase())).length >= 2);
      if (shared.length >= Math.min(2, keys.length)) {
        const rows = [['Merkmal', ...filled.map((s) => s.title)]];
        for (const k of keys) rows.push([k, ...kv.map((list) => list.find((p) => p?.key.toLowerCase() === k.toLowerCase())?.value ?? '–')]);
        return out(markdownTable(rows));
      }
    }
    if (filled.length <= 4) {
      // lists side by side (Vorteile | Nachteile)
      const n = Math.max(...filled.map((s) => s.items.length));
      const rows = [filled.map((s) => s.title)];
      for (let i = 0; i < n; i++) rows.push(filled.map((s) => (s.items[i] ? plain(s.items[i].text) : '')));
      return out(markdownTable(rows));
    }
    // many sections: one row each
    return out(markdownTable([['Thema', 'Inhalt'], ...filled.map((s) => [s.title, s.items.map((i) => plain(i.text)).join('; ')])]));
  }

  const entries = body.filter((l) => l.kind === 'li' || l.kind === 'p');
  const pairs = entries.map((l) => splitKV(l.text));
  const good = pairs.filter((p): p is { key: string; value: string } => !!p);
  if (good.length >= 2 && good.length >= entries.length * 0.6) {
    const [a, b] = kvHeader(good);
    const ordered = entries.every((l) => l.ordered);
    const rows = ordered
      ? [['Nr.', a, b], ...entries.map((l, i) => [`${i + 1}.`, pairs[i]?.key ?? '', pairs[i]?.value ?? plain(l.text)])]
      : [[a, b], ...entries.map((l, i) => [pairs[i]?.key ?? plain(l.text), pairs[i]?.value ?? ''])];
    return out(markdownTable(rows));
  }
  const items = body.filter((l) => l.kind === 'li' && l.level === 0);
  if (items.length >= 2) {
    // a plain list: numbered steps, or items with sub-points
    const sub = (idx: number) => {
      const start = body.indexOf(items[idx]);
      const end = idx + 1 < items.length ? body.indexOf(items[idx + 1]) : body.length;
      return body.slice(start + 1, end).filter((l) => l.kind === 'li').map((l) => plain(l.text)).join('; ');
    };
    const hasSub = items.some((_, i) => sub(i));
    if (items.every((l) => l.ordered)) return out(markdownTable([['Schritt', 'Beschreibung'], ...items.map((l, i) => [`${i + 1}.`, plain(l.text) + (sub(i) ? `: ${sub(i)}` : '')])]));
    if (hasSub) return out(markdownTable([['Punkt', 'Details'], ...items.map((l, i) => [plain(l.text), sub(i)])]));
  }
  return null;
}

// ---------------------------------------------------------------- mind maps

interface Node {
  label: string;
  children: Node[];
}

/** a short label for a branch: the key of "Key: value", else the first clause */
export function shortLabel(s: string, max = 42): string {
  let t = plain(s).replace(/[:：]$/, '');
  if (t.includes('$') || t.length <= max) return t;
  for (const sep of [' – ', ' — ', ': ', '; ', ', ', '. ', ' (']) {
    const i = t.indexOf(sep);
    if (i >= 10 && i <= max) return t.slice(0, i);
  }
  t = t.slice(0, max + 1);
  return t.slice(0, Math.max(t.lastIndexOf(' '), 12)) + ' …';
}

function valueChildren(value: string): Node[] {
  const v = plain(value).replace(/\.$/, '');
  if (!v) return [];
  if (!v.includes('$')) {
    const parts = v.split(/,\s*|;\s*|\s+und\s+|\s+sowie\s+/).map((x) => x.trim()).filter(Boolean);
    if (parts.length >= 2 && parts.length <= 6 && parts.every((x) => words(x) <= 5)) return parts.map((label) => ({ label, children: [] }));
  }
  return [{ label: shortLabel(v, 46), children: [] }];
}

/** Text -> ```mindmap block (main topic, branches from headings/lists, details below). */
export function toMindmap(text: string): string | null {
  const lines = outline(text);
  if (!lines.length) return null;
  const heads = lines.filter((l) => l.kind === 'h');
  const minH = Math.min(...heads.map((h) => h.level));
  let rootLabel = 'Thema';
  let body = lines;
  if (lines[0].kind === 'h' && heads.filter((h) => h.level === minH).length === 1) {
    rootLabel = lines[0].text;
    body = lines.slice(1);
  } else if (lines[0].kind === 'p' && words(plain(lines[0].text)) <= 6) {
    rootLabel = plain(lines[0].text).replace(/[:.]$/, '');
    body = lines.slice(1);
  }
  const root: Node = { label: shortLabel(rootLabel, 36), children: [] };
  // stack of open branches by depth key (headings 0..7, list items 10 + indent)
  const stack: { key: number; node: Node }[] = [{ key: -1, node: root }];
  const add = (key: number, node: Node) => {
    while (stack.length > 1 && stack[stack.length - 1].key >= key) stack.pop();
    stack[stack.length - 1].node.children.push(node);
    stack.push({ key, node });
  };
  for (const l of body) {
    if (l.kind === 'h') {
      add(l.level, { label: shortLabel(l.text, 36), children: [] });
      continue;
    }
    const key = l.kind === 'li' ? 10 + l.level : 10;
    const kv = splitKV(l.text);
    if (kv) add(key, { label: shortLabel(kv.key, 36), children: valueChildren(kv.value) });
    else if (l.kind === 'p') {
      // a paragraph: its sentences become short points
      const sentences = plain(l.text).split(/(?<=[.!?])\s+(?=[A-ZÄÖÜ])/).filter((x) => words(x) >= 2);
      for (const s of sentences.slice(0, 4)) add(key, { label: shortLabel(s.replace(/\.$/, ''), 46), children: [] });
    } else add(key, { label: shortLabel(l.text, 46), children: [] });
  }
  if (rootLabel === 'Thema') {
    // no title: take one from the text
    const first = body.find((l) => l.kind === 'p');
    const noun = first && /^(?:Der|Die|Das|Ein|Eine|The|A|An|Le|La|Les|El|Il)\s+([A-ZÄÖÜ][\wäöüß-]+)/.exec(plain(first.text));
    if (root.children.length === 1 && root.children[0].children.length >= 2) {
      root.label = root.children[0].label;
      root.children = root.children[0].children;
    } else if (noun) root.label = noun[1];
    else if (body.every((l) => l.kind !== 'li' || l.ordered) && body.some((l) => l.ordered)) root.label = 'Schritte';
    else if (root.children.length <= 3) root.label = root.children.map((c) => c.label).join(' & ');
    else root.label = 'Überblick';
  }
  if (!root.children.length) return null;
  const out: string[] = [];
  const write = (n: Node, depth: number) => {
    out.push(`${'  '.repeat(depth)}${n.label}`);
    n.children.forEach((c) => write(c, depth + 1));
  };
  write(root, 0);
  return '```mindmap\n' + out.join('\n') + '\n```';
}
