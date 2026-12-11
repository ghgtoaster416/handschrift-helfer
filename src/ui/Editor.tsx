// Text input with the handclone-style toolbar: highlighter, underline, box, heading, list.
import { useRef, useState } from 'react';
import { toMindmap, toTable } from '../core/text/convert';
import { countAiFormatting, stripAiFormatting } from '../core/text/parse';
import { pastedText } from './paste';

interface Props {
  text: string;
  onChange: (t: string) => void;
}

export function Editor({ text, onChange }: Props) {
  const ta = useRef<HTMLTextAreaElement>(null);
  const [find, setFind] = useState<{ open: boolean; a: string; b: string }>({ open: false, a: '', b: '' });
  // text before the last "Als Tabelle/Mindmap", for one-tap undo
  const [before, setBefore] = useState<{ text: string; after: string } | null>(null);
  const [note, setNote] = useState('');
  const aiCount = countAiFormatting(text);

  /** converts the selection (or everything) into a table or a mind map */
  const convert = (fn: (t: string) => string | null, what: string) => {
    const el = ta.current!;
    const { selectionStart: s, selectionEnd: e } = el;
    const part = e > s ? text.slice(s, e) : text;
    const result = fn(part);
    if (!result) {
      setNote(`Daraus konnte ich keine ${what} machen. Tipp: Stichpunkte wie „Begriff: Erklärung“ oder Überschriften mit Listen darunter funktionieren am besten.`);
      return;
    }
    const next = e > s ? text.slice(0, s) + result + text.slice(e) : result;
    setBefore({ text, after: next });
    setNote('');
    onChange(next);
  };

  const wrap = (before: string, after = before) => {
    const el = ta.current!;
    const { selectionStart: s, selectionEnd: e } = el;
    const sel = text.slice(s, e) || 'Text';
    onChange(text.slice(0, s) + before + sel + after + text.slice(e));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(s + before.length, s + before.length + sel.length);
    });
  };

  const prefixLines = (prefix: string) => {
    const el = ta.current!;
    const s = text.lastIndexOf('\n', el.selectionStart - 1) + 1;
    let e = text.indexOf('\n', el.selectionEnd);
    if (e < 0) e = text.length;
    const block = text
      .slice(s, e)
      .split('\n')
      .map((l) => (l.startsWith(prefix) ? l.slice(prefix.length) : prefix + l.replace(/^(#+\s|-\s)/, '')))
      .join('\n');
    onChange(text.slice(0, s) + block + text.slice(e));
  };

  const pasteFromClipboard = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (t) onChange(t);
    } catch {
      alert('Einfügen wurde nicht erlaubt. Tippe ins Textfeld und wähle „Einfügen“.');
    }
  };

  return (
    <div className="editor card">
      <div className="toolbar">
        <button title="Textmarker (==Text==)" onClick={() => wrap('==')}>🖍️<span>Marker</span></button>
        <button title="Unterstreichen (__Text__)" onClick={() => wrap('__')}><u>U</u><span>Unterstr.</span></button>
        <button title="Kasten ([[Text]])" onClick={() => wrap('[[', ']]')}>▢<span>Kasten</span></button>
        <button title="Überschrift (## )" onClick={() => prefixLines('## ')}><b>H</b><span>Titel</span></button>
        <button title="Liste (- )" onClick={() => prefixLines('- ')}>☰<span>Liste</span></button>
        <span className="spacer" />
        <button title="Aus der Zwischenablage einfügen" onClick={pasteFromClipboard}>📋<span>Einfügen</span></button>
        <button title="Alles löschen" onClick={() => onChange('')} disabled={!text}>🗑<span>Leeren</span></button>
      </div>
      <textarea
        ref={ta}
        value={text}
        placeholder={'Füg hier Claudes Antwort ein (oder tippe los).\n\nÜberschriften, Stichpunkte, **fett**, Tabellen und Formeln werden erkannt.'}
        onChange={(e) => onChange(e.target.value)}
        onPaste={(e) => {
          const md = pastedText(e);
          if (md != null) {
            e.preventDefault();
            const el = e.currentTarget;
            onChange(text.slice(0, el.selectionStart) + md + text.slice(el.selectionEnd));
          }
        }}
        spellCheck={false}
      />
      <div className="editor-foot">
        <button onClick={() => convert(toTable, 'Tabelle')} title="Macht aus dem Text (oder der Markierung) eine Tabelle">▦ Als Tabelle</button>
        <button onClick={() => convert(toMindmap, 'Mindmap')} title="Macht aus dem Text (oder der Markierung) eine Mindmap">🧠 Als Mindmap</button>
        {before && before.after === text && (
          <button onClick={() => { onChange(before.text); setBefore(null); }}>↶ Wie vorher</button>
        )}
        <button onClick={() => setFind({ ...find, open: !find.open })}>🔍 Suchen & ersetzen</button>
        {aiCount > 0 && (
          <button className="ai" onClick={() => onChange(stripAiFormatting(text))} title="Entfernt **, ##, Emojis usw.">
            ✨ KI-Formatierung entfernen <span className="badge">{aiCount}</span>
          </button>
        )}
        <span className="muted count">{text.length} Zeichen</span>
      </div>
      {note && (
        <p className="hint editor-note" onClick={() => setNote('')}>{note}</p>
      )}
      {find.open && (
        <div className="find">
          <input placeholder="Suchen" value={find.a} onChange={(e) => setFind({ ...find, a: e.target.value })} />
          <input placeholder="Ersetzen durch" value={find.b} onChange={(e) => setFind({ ...find, b: e.target.value })} />
          <button disabled={!find.a} onClick={() => onChange(text.split(find.a).join(find.b))}>
            Alle ersetzen ({find.a ? text.split(find.a).length - 1 : 0})
          </button>
        </div>
      )}
    </div>
  );
}
