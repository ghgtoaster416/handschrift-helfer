// Pasted HTML from claude.ai / ChatGPT (selected text, not the copy button) -> Markdown.
// The important part: KaTeX formulas come back as $TeX$ instead of garbled duplicate text.
import { toTable } from '../core/text/convert';

export function htmlToMarkdown(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  // formulas: keep the TeX source
  doc.querySelectorAll('.katex-display, .katex').forEach((el) => {
    if (!el.isConnected) return;
    const tex = el.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
    if (tex == null) return;
    const display = el.classList.contains('katex-display');
    el.replaceWith(doc.createTextNode(display ? `\n$$${tex}$$\n` : `$${tex}$`));
  });
  doc.querySelectorAll('math').forEach((el) => {
    const tex = el.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
    el.replaceWith(doc.createTextNode(tex ? `$${tex}$` : el.textContent ?? ''));
  });
  return walk(doc.body).replace(/\n{3,}/g, '\n\n').trim();
}

function walk(node: Node, listDepth = 0): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replace(/\s+/g, ' ');
  if (!(node instanceof HTMLElement)) return '';
  const kids = (d = listDepth) => Array.from(node.childNodes).map((n) => walk(n, d)).join('');
  const tag = node.tagName.toLowerCase();
  switch (tag) {
    case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6':
      return `\n\n${'#'.repeat(+tag[1])} ${kids().trim()}\n\n`;
    case 'p': case 'div': case 'section': case 'article':
      return `\n${kids()}\n`;
    case 'br':
      return '\n';
    case 'strong': case 'b':
      return `**${kids()}**`;
    case 'em': case 'i':
      return kids();
    case 'code':
      return kids();
    case 'pre':
      return `\n\`\`\`\n${node.textContent ?? ''}\n\`\`\`\n`;
    case 'ul': case 'ol': {
      let i = 0;
      const items = Array.from(node.children).filter((c) => c.tagName === 'LI');
      return '\n' + items.map((li) => {
        i++;
        const marker = tag === 'ol' ? `${i}.` : '-';
        return `${'  '.repeat(listDepth)}${marker} ${Array.from(li.childNodes).map((n) => walk(n, listDepth + 1)).join('').trim()}`;
      }).join('\n') + '\n';
    }
    case 'table': {
      const rows = Array.from(node.querySelectorAll('tr')).map((tr) =>
        Array.from(tr.children).map((td) => walk(td).trim().replace(/\|/g, '/')),
      );
      if (!rows.length) return '';
      const head = `| ${rows[0].join(' | ')} |`;
      const sep = `|${rows[0].map(() => '---').join('|')}|`;
      return `\n\n${[head, sep, ...rows.slice(1).map((r) => `| ${r.join(' | ')} |`)].join('\n')}\n\n`;
    }
    case 'hr':
      return '\n---\n';
    case 'button': case 'svg': case 'style': case 'script':
      return '';
    default:
      return kids();
  }
}

/** Decides what to insert for a paste event. */
export function pastedText(e: ClipboardEvent | React.ClipboardEvent): string | null {
  const cd = e.clipboardData;
  if (!cd) return null;
  const html = cd.getData('text/html');
  const plain = cd.getData('text/plain');
  // Claude's copy button gives Markdown as plain text: prefer it.
  if (html && /katex|<math/i.test(html) && !/\$[^$]+\$/.test(plain)) return htmlToMarkdown(html);
  // cells copied from Numbers/Excel/Google Sheets (tab-separated) become a table
  const rows = plain.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim());
  const tabs = rows.map((l) => l.split('\t').length - 1);
  if (rows.length >= 2 && tabs[0] > 0 && tabs.every((n) => n === tabs[0])) return `\n${toTable(plain)}\n`;
  if (html && /<table/i.test(html) && !plain.includes('|')) return htmlToMarkdown(html);
  return null; // default paste
}
