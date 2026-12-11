// Bottom settings: handwriting, pen, paper, and "more" (spacing, slant, neatness ...).
import { useState } from 'react';
import type { WritingSettings } from '../core/layout';
import type { Profile } from '../core/model';
import { FORMATS, KINDS, PAPER_COLORS, type PaperSettings } from '../core/paper';
import { HIGHLIGHT_COLORS, INK_COLORS, PEN_WIDTHS } from '../core/pens';

interface Props {
  w: WritingSettings;
  paper: PaperSettings;
  profiles: Profile[];
  profileId: string | null;
  onW: (w: WritingSettings) => void;
  onPaper: (p: PaperSettings) => void;
  onProfile: (id: string | null) => void;
}

type Panel = 'font' | 'pen' | 'paper' | 'more' | null;

export function SettingsBar({ w, paper, profiles, profileId, onW, onPaper, onProfile }: Props) {
  const [open, setOpen] = useState<Panel>(null);
  const profile = profiles.find((p) => p.id === profileId);
  const toggle = (p: Panel) => setOpen(open === p ? null : p);
  const set = <K extends keyof WritingSettings>(k: K, v: WritingSettings[K]) => onW({ ...w, [k]: v });
  const setP = <K extends keyof PaperSettings>(k: K, v: PaperSettings[K]) => onPaper({ ...paper, [k]: v });
  const ink = INK_COLORS.find((c) => c.hex === w.color);

  return (
    <div className="settings card">
      <div className="pills">
        <button className={`pill ${open === 'font' ? 'on' : ''}`} onClick={() => toggle('font')}>
          <small>Schrift · {w.size.toFixed(1).replace('.', ',')}×</small>
          {profile ? profile.name : 'Demo-Schrift'}
        </button>
        <button className={`pill ${open === 'pen' ? 'on' : ''}`} onClick={() => toggle('pen')}>
          <small>Kugelschreiber</small>
          <span><span className="dot" style={{ background: w.color }} /> {ink?.name ?? 'Eigene Farbe'}</span>
        </button>
        <button className={`pill ${open === 'paper' ? 'on' : ''}`} onClick={() => toggle('paper')}>
          <small>Papier · {FORMATS[paper.format].label}</small>
          {KINDS[paper.kind]}
        </button>
        <button className={`pill narrow ${open === 'more' ? 'on' : ''}`} onClick={() => toggle('more')}>
          <small>Mehr</small>⚙︎
        </button>
      </div>

      {open === 'font' && (
        <div className="panel">
          <label>Handschrift
            <select value={profileId ?? ''} onChange={(e) => onProfile(e.target.value || null)}>
              <option value="">Demo-Schrift (zum Ausprobieren)</option>
              {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <Slider label="Größe" min={0.6} max={1.8} step={0.05} value={w.size} onChange={(v) => set('size', v)} fmt={(v) => `${v.toFixed(2)}×`} />
          <label>Buchstaben-Position
            <select value={w.align} onChange={(e) => set('align', e.target.value as WritingSettings['align'])}>
              <option value="center">Mittig zwischen den Linien (empfohlen)</option>
              <option value="line">Gleichmäßig auf der Linie</option>
              <option value="raw">Genau wie geschrieben</option>
            </select>
          </label>
          <Slider label="Natürlichkeit" min={0} max={2} step={0.1} value={w.messiness} onChange={(v) => set('messiness', v)} fmt={(v) => (v < 0.5 ? 'sehr ordentlich' : v < 1.3 ? 'natürlich' : 'locker')} />
          <button onClick={() => set('seed', Math.floor(Math.random() * 1e9))}>🎲 Neu würfeln (andere Varianten)</button>
        </div>
      )}

      {open === 'pen' && (
        <div className="panel">
          <div className="seg">
            {PEN_WIDTHS.map((p) => (
              <button key={p.label} className={Math.abs(w.width - p.value) < 0.01 ? 'on' : ''} onClick={() => set('width', p.value)}>{p.label}</button>
            ))}
          </div>
          <div className="swatches">
            {INK_COLORS.map((c) => (
              <button key={c.hex} title={c.name} className={`swatch ${w.color === c.hex ? 'on' : ''}`} style={{ background: c.hex }} onClick={() => set('color', c.hex)} />
            ))}
            <label className="swatch custom" title="Eigene Farbe">
              <input type="color" value={w.color} onChange={(e) => set('color', e.target.value)} />
            </label>
          </div>
        </div>
      )}

      {open === 'paper' && (
        <div className="panel">
          <div className="seg wrap">
            {(Object.keys(KINDS) as (keyof typeof KINDS)[]).map((k) => (
              <button key={k} className={paper.kind === k ? 'on' : ''} onClick={() => setP('kind', k)}>{KINDS[k]}</button>
            ))}
          </div>
          <div className="seg">
            {(Object.keys(PAPER_COLORS) as (keyof typeof PAPER_COLORS)[]).map((k) => (
              <button key={k} className={paper.color === k ? 'on' : ''} onClick={() => setP('color', k)}>{PAPER_COLORS[k].label}</button>
            ))}
          </div>
          <div className="seg wrap">
            {(Object.keys(FORMATS) as (keyof typeof FORMATS)[]).map((k) => (
              <button key={k} className={paper.format === k ? 'on' : ''} onClick={() => setP('format', k)}>{FORMATS[k].label}</button>
            ))}
          </div>
          {paper.format !== 'goodnotes' && <p className="hint">Für GoodNotes ist „GoodNotes Standard“ getestet. Andere Formate sind in der GoodNotes-Datei noch experimentell.</p>}
          <label className="toggle"><input type="checkbox" checked={paper.landscape} onChange={(e) => setP('landscape', e.target.checked)} /> Querformat</label>
          <label className="toggle"><input type="checkbox" checked={paper.marginLine} onChange={(e) => setP('marginLine', e.target.checked)} /> Randlinie</label>
        </div>
      )}

      {open === 'more' && (
        <div className="panel">
          <Slider label="Zeilenabstand" min={1} max={3} step={1} value={w.lineSpacing} onChange={(v) => set('lineSpacing', v)} fmt={(v) => (v === 1 ? 'jede Zeile' : `jede ${v}. Zeile`)} />
          <Slider label="Buchstabenabstand" min={0.5} max={2} step={0.05} value={w.letterSpacing} onChange={(v) => set('letterSpacing', v)} fmt={(v) => `${v.toFixed(2)}×`} />
          <Slider label="Wortabstand" min={0.5} max={2.5} step={0.05} value={w.wordSpacing} onChange={(v) => set('wordSpacing', v)} fmt={(v) => `${v.toFixed(2)}×`} />
          <Slider label="Neigung" min={-15} max={20} step={1} value={w.slant} onChange={(v) => set('slant', v)} fmt={(v) => `${v}°`} />
          <label>Überschriften
            <select value={w.headingStyle} onChange={(e) => set('headingStyle', e.target.value as WritingSettings['headingStyle'])}>
              <option value="underline">größer + unterstrichen</option>
              <option value="plain">nur größer</option>
            </select>
          </label>
          <label>Fett gedruckt
            <select value={w.boldStyle} onChange={(e) => set('boldStyle', e.target.value as WritingSettings['boldStyle'])}>
              <option value="highlight">mit Textmarker</option>
              <option value="underline">unterstrichen</option>
              <option value="plain">normal</option>
            </select>
          </label>
          <div className="swatches">
            <span className="muted">Textmarker:</span>
            {HIGHLIGHT_COLORS.map((c) => (
              <button key={c.hex} title={c.name} className={`swatch ${w.highlightColor === c.hex ? 'on' : ''}`} style={{ background: c.hex }} onClick={() => set('highlightColor', c.hex)} />
            ))}
          </div>
          <label>Tabellen
            <select value={w.tableStyle} onChange={(e) => set('tableStyle', e.target.value as WritingSettings['tableStyle'])}>
              <option value="grid">mit allen Linien (Gitter)</option>
              <option value="inner">nur innere Linien</option>
              <option value="header">T-Tabelle (Kopflinie + Spalten)</option>
              <option value="none">ohne Linien</option>
            </select>
          </label>
          <label>Aufzählungszeichen
            <select value={w.bullet} onChange={(e) => set('bullet', e.target.value as WritingSettings['bullet'])}>
              <option value="–">Strich –</option>
              <option value="•">Punkt •</option>
            </select>
          </label>
          <label className="toggle"><input type="checkbox" checked={w.removeEmojis} onChange={(e) => set('removeEmojis', e.target.checked)} /> Emojis weglassen</label>
        </div>
      )}
    </div>
  );
}

function Slider(p: { label: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void; fmt: (v: number) => string }) {
  return (
    <label className="slider">
      <span>{p.label} <em>{p.fmt(p.value)}</em></span>
      <input type="range" min={p.min} max={p.max} step={p.step} value={p.value} onChange={(e) => p.onChange(parseFloat(e.target.value))} />
    </label>
  );
}
