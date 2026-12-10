// Handwriting setup: overview of all character sets and the writing screen.
import { useMemo, useRef, useState } from 'react';
import type { GlyphStroke, Profile } from '../core/model';
import { CHARSETS } from './charsets';
import { makeVariant, outliers } from './normalize';
import { WritingPad } from './WritingPad';

export const TARGET_VARIANTS = 10;

interface Props {
  profile: Profile;
  onSave: (p: Profile) => void;
  onClose: () => void;
  /** start directly on these characters (e.g. missing ones) */
  focusChars?: string[];
}

export function Setup({ profile, onSave, onClose, focusChars }: Props) {
  const [penOnly, setPenOnly] = useState(true);
  const [queue, setQueue] = useState<string[] | null>(focusChars?.length ? focusChars : null);
  const [pos, setPos] = useState(0);
  const boxes = useRef<GlyphStroke[][]>([]);
  const [name, setName] = useState(profile.name);

  const count = (ch: string) => profile.glyphs[ch]?.length ?? 0;
  const done = (ch: string) => count(ch) >= TARGET_VARIANTS;
  const requiredChars = CHARSETS.filter((s) => s.required).flatMap((s) => s.chars);
  const requiredDone = requiredChars.filter((c) => count(c) > 0).length;

  const saveCurrent = () => {
    if (!queue) return profile;
    const ch = queue[pos];
    const variants = boxes.current.filter((b) => b.length > 0).map((b) => makeVariant(b));
    const glyphs = { ...profile.glyphs };
    if (variants.length) glyphs[ch] = variants;
    else delete glyphs[ch];
    const next = { ...profile, name, glyphs };
    onSave(next);
    return next;
  };

  if (queue) {
    const ch = queue[pos];
    const set = CHARSETS.find((s) => s.chars.includes(ch));
    const initial = profile.glyphs[ch] ?? [];
    const odd = outliers(initial);
    return (
      <div className="setup">
        <div className="setup-head">
          <button className="ghost" onClick={() => { saveCurrent(); setQueue(null); }}>← Übersicht</button>
          <div className="setup-progress">
            {set?.label} · Zeichen {pos + 1} von {queue.length}
            <div className="bar"><div style={{ width: `${((pos + 1) / queue.length) * 100}%` }} /></div>
          </div>
          <label className="toggle">
            <input type="checkbox" checked={!penOnly} onChange={(e) => setPenOnly(!e.target.checked)} />
            Finger erlauben
          </label>
        </div>
        <div className="write-title">
          <span className="big-char">{ch === ' ' ? '␣' : ch}</span>
          <div>
            <b>Schreib „{ch}“ bis zu {TARGET_VARIANTS}-mal</b> – jedes Mal so, wie du es normal schreibst.
            <br />
            <small>
              Kleinbuchstaben zwischen Grund- und gestrichelter Linie, Großbuchstaben und Oberlängen bis oben, Unterlängen (g, p, y …) nach unten.
              {set?.hint ? ` ${set.hint}` : ''}
            </small>
            {odd.size > 0 && <div className="warn">Eine Variante ist deutlich größer oder kleiner als die anderen – evtl. neu schreiben.</div>}
          </div>
        </div>
        <WritingPad
          key={`${ch}-${pos}`}
          initial={initial}
          count={TARGET_VARIANTS}
          penOnly={penOnly}
          onPenSeen={() => setPenOnly(true)}
          onChange={(b) => (boxes.current = b)}
        />
        <div className="setup-nav">
          <button disabled={pos === 0} onClick={() => { saveCurrent(); setPos(pos - 1); }}>← Zurück</button>
          <button className="ghost" onClick={() => (pos + 1 < queue.length ? setPos(pos + 1) : setQueue(null))}>Überspringen</button>
          <button
            className="primary"
            onClick={() => {
              saveCurrent();
              if (pos + 1 < queue.length) setPos(pos + 1);
              else {
                setQueue(null);
                if (focusChars?.length) onClose();
              }
            }}
          >
            Speichern & weiter →
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="setup">
      <div className="setup-head">
        <button className="ghost" onClick={onClose}>← Zurück zum Schreiben</button>
        <label className="name-field">
          Name der Handschrift
          <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => onSave({ ...profile, name })} />
        </label>
      </div>
      <p className="lead">
        Schreib jedes Zeichen bis zu {TARGET_VARIANTS}-mal. Je mehr Varianten, desto echter wirkt die Schrift.
        Du kannst jederzeit aufhören und später weitermachen – alles wird sofort auf diesem Gerät gespeichert.
        <br />
        Pflicht-Zeichen geschafft: <b>{requiredDone} / {requiredChars.length}</b>
      </p>
      {CHARSETS.map((s) => {
        const complete = s.chars.filter(done).length;
        const todo = s.chars.filter((c) => !done(c));
        return (
          <section key={s.id} className="charset">
            <div className="charset-head">
              <h3>
                {s.label} {s.required ? '' : <span className="optional">optional</span>}
              </h3>
              <span className="muted">{complete} / {s.chars.length} fertig</span>
              <button
                className="primary small"
                onClick={() => {
                  setQueue(todo.length ? todo : s.chars);
                  setPos(0);
                }}
              >
                {complete === 0 ? 'Starten' : todo.length ? 'Weiter' : 'Überarbeiten'}
              </button>
            </div>
            <div className="chips">
              {s.chars.map((c, i) => (
                <button
                  key={c}
                  className={`chip ${done(c) ? 'done' : count(c) ? 'part' : ''}`}
                  title={`${count(c)} Varianten`}
                  onClick={() => {
                    setQueue(s.chars);
                    setPos(i);
                  }}
                >
                  {c}
                  <small>{count(c)}</small>
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export function useProfileStats(profile: Profile | null) {
  return useMemo(() => {
    if (!profile) return { chars: 0, variants: 0 };
    const vals = Object.values(profile.glyphs);
    return { chars: vals.length, variants: vals.reduce((s, v) => s + v.length, 0) };
  }, [profile]);
}
