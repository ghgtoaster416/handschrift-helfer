import { useEffect, useMemo, useRef, useState } from 'react';
import { useAccess } from './access/AccessGate';
import { CodesDialog } from './access/CodesDialog';
import { Setup } from './capture/Setup';
import { DEFAULT_WRITING, layoutText, type WritingSettings } from './core/layout';
import type { Profile, RenderedDocument } from './core/model';
import { DEFAULT_PAPER, type PaperSettings } from './core/paper';
import { INK_COLORS, isDarkInk } from './core/pens';
import { uuid } from './core/rng';
import { db, loadSetting, saveSetting, type HistoryEntry } from './storage/db';
import { Editor } from './ui/Editor';
import { ExportDialog } from './ui/ExportDialog';
import { shareOrDownload } from './ui/share';
import { HelpDialog } from './ui/HelpDialog';
import { Presence } from './ui/Presence';
import { Preview } from './ui/Preview';
import { SettingsBar } from './ui/SettingsBar';
import { ThemeMenu } from './ui/ThemeMenu';

const SAMPLE = `## Lernzettel: Französische Revolution

- **1789:** Beginn der Französischen Revolution.
- **Gründe:** Armut, Hunger und ungerechte Verteilung von Reichtum.
- **Stände:** Adel und Kirche hatten viele Vorteile, das Volk musste hohe Steuern zahlen.
- **Ziele:** Freiheit, Gleichheit und Brüderlichkeit.`;

function readHashText(): string | null {
  const m = /^#text=(.*)$/s.exec(location.hash);
  if (!m) return null;
  history.replaceState(null, '', location.pathname + location.search);
  try {
    return decodeURIComponent(m[1].replace(/\+/g, ' '));
  } catch {
    return m[1];
  }
}

export default function App() {
  const [text, setText] = useState<string>(() => readHashText() ?? localStorage.getItem('hh.text') ?? SAMPLE);
  // only the ballpoint is offered (it is what GoodNotes opens as real ink)
  const [w, setW] = useState<WritingSettings>(() => ({ ...loadSetting('writing', DEFAULT_WRITING), pen: 'ballpoint' }));
  const [paper, setPaper] = useState<PaperSettings>(() => loadSetting('paper', DEFAULT_PAPER));
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [profileId, setProfileId] = useState<string | null>(() => localStorage.getItem('hh.profile'));
  const [doc, setDoc] = useState<RenderedDocument | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<{ setup: boolean; focus?: string[] }>({ setup: false });
  const [dialog, setDialog] = useState<'export' | 'help' | 'menu' | 'theme' | 'name' | 'codes' | null>(null);
  const access = useAccess();
  const [historyList, setHistoryList] = useState<HistoryEntry[]>([]);
  const importRef = useRef<HTMLInputElement>(null);

  const profile = profiles.find((p) => p.id === profileId) ?? null;

  // load stored data
  useEffect(() => {
    db.profiles().then(setProfiles).catch(() => setProfiles([]));
    db.history().then(setHistoryList).catch(() => {});
    const onHash = () => {
      const t = readHashText();
      if (t) setText(t);
    };
    window.addEventListener('hashchange', onHash);
    // warm up the export code in the background (fast dialog, works offline later)
    const warm = setTimeout(() => import('./ui/exporters').catch(() => {}), 2500);
    return () => {
      window.removeEventListener('hashchange', onHash);
      clearTimeout(warm);
    };
  }, []);

  // Escape closes any dialog; a tap outside closes the small menus
  useEffect(() => {
    if (!dialog) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDialog(null);
    const onDown = (e: PointerEvent) => {
      if ((dialog === 'menu' || dialog === 'theme') && !(e.target as Element).closest?.('.menu, .head-actions')) setDialog(null);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [dialog]);

  useEffect(() => localStorage.setItem('hh.text', text), [text]);
  useEffect(() => saveSetting('writing', w), [w]);
  useEffect(() => saveSetting('paper', paper), [paper]);
  useEffect(() => {
    if (profileId) localStorage.setItem('hh.profile', profileId);
    else localStorage.removeItem('hh.profile');
  }, [profileId]);

  // live layout (debounced)
  useEffect(() => {
    setBusy(true);
    const t = setTimeout(() => {
      setDoc(layoutText(text, profile, paper, w));
      setBusy(false);
    }, 180);
    return () => clearTimeout(t);
  }, [text, profile, paper, w]);

  // dark ink would vanish on black paper (and white ink on white paper): swap automatically
  const changePaper = (p: PaperSettings) => {
    if (p.color === 'dark' && isDarkInk(w.color)) setW({ ...w, color: '#f5f5f2' });
    else if (p.color !== 'dark' && paper.color === 'dark' && !isDarkInk(w.color)) setW({ ...w, color: '#12358c' });
    setPaper(p);
  };

  const saveProfile = async (p: Profile) => {
    await db.saveProfile(p);
    setProfiles(await db.profiles());
  };

  const newProfile = () => setDialog('name');

  const createProfile = async (name: string) => {
    const p: Profile = { id: uuid(), name, version: 1, createdAt: Date.now(), updatedAt: Date.now(), glyphs: {} };
    await saveProfile(p);
    setProfileId(p.id);
    setDialog(null);
    setView({ setup: true });
  };

  const exportProfile = () => {
    if (!profile) return;
    const blob = new Blob([JSON.stringify(profile)], { type: 'application/json' });
    const file = new File([blob], `Handschrift - ${profile.name}.json`, { type: 'application/json' });
    shareOrDownload([file], false);
  };

  const importProfile = async (f: File) => {
    try {
      const p = JSON.parse(await f.text()) as Profile;
      if (p.version !== 1 || typeof p.glyphs !== 'object') throw new Error('Keine Handschrift-Datei');
      const exists = profiles.some((x) => x.id === p.id);
      const imported = exists && !confirm(`„${p.name}“ gibt es schon. Überschreiben?`) ? { ...p, id: uuid(), name: `${p.name} (Kopie)` } : p;
      await saveProfile(imported);
      setProfileId(imported.id);
      alert(`„${imported.name}“ geladen (${Object.keys(imported.glyphs).length} Zeichen).`);
    } catch (e) {
      alert(`Die Datei konnte nicht geladen werden: ${(e as Error).message}`);
    }
  };

  const inkName = INK_COLORS.find((c) => c.hex === w.color)?.name ?? 'Eigene Farbe';
  const missing = doc?.missing ?? [];
  const stats = useMemo(() => {
    if (!profile) return null;
    const v = Object.values(profile.glyphs);
    return { chars: v.length, variants: v.reduce((s, x) => s + x.length, 0) };
  }, [profile]);

  if (view.setup && profile) {
    return (
      <Setup
        profile={profile}
        focusChars={view.focus}
        onSave={saveProfile}
        onClose={() => setView({ setup: false })}
      />
    );
  }

  return (
    <div className="app">
      <header>
        <div className="logo">
          <span className="mark">✍︎</span> <span className="logo-text">Goodnotes Helfer</span>
        </div>
        <div className="head-actions">
          {access?.role === 'master' && (
            <button className="ghost" onClick={() => setDialog('codes')} aria-label="Codes">
              🔑 <span className="label">Codes</span>
            </button>
          )}
          <button className="ghost" onClick={() => setDialog(dialog === 'theme' ? null : 'theme')} aria-label="Design">
            🎨 <span className="label">Design</span>
          </button>
          <button className="ghost" onClick={() => setDialog('help')}>Hilfe</button>
          <button className="ghost" onClick={() => setDialog(dialog === 'menu' ? null : 'menu')}>
            Handschrift ▾
          </button>
        </div>
        <Presence show={dialog === 'theme'}>
          <ThemeMenu onClose={() => setDialog(null)} />
        </Presence>
        <Presence show={dialog === 'menu'}>
          <div className="menu card" onMouseLeave={() => setDialog(null)}>
            {profile ? (
              <>
                <div className="menu-title">{profile.name}<small>{stats?.chars} Zeichen · {stats?.variants} Varianten</small></div>
                <button onClick={() => { setDialog(null); setView({ setup: true }); }}>✍️ Einrichten / weiterschreiben</button>
                <button onClick={exportProfile}>💾 Sichern (Datei)</button>
                <button
                  className="danger"
                  onClick={async () => {
                    if (!confirm(`Handschrift „${profile.name}“ wirklich löschen? Das geht nicht rückgängig – sichere sie vorher, falls du sie behalten willst.`)) return;
                    await db.deleteProfile(profile.id);
                    setProfiles(await db.profiles());
                    setProfileId(null);
                    setDialog(null);
                  }}
                >
                  🗑 Löschen
                </button>
                <hr />
              </>
            ) : (
              <p className="muted small">Noch keine eigene Handschrift – gerade schreibt die Demo-Schrift.</p>
            )}
            {profiles.filter((p) => p.id !== profileId).map((p) => (
              <button key={p.id} onClick={() => { setProfileId(p.id); setDialog(null); }}>↔ {p.name}</button>
            ))}
            <button onClick={newProfile}>＋ Neue Handschrift</button>
            <button onClick={() => importRef.current?.click()}>📂 Laden (Datei)</button>
          </div>
        </Presence>
        <input
          ref={importRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) importProfile(f);
            e.target.value = '';
            setDialog(null);
          }}
        />
      </header>

      {!profile && (
        <div className="banner">
          <span>Du siehst die <b>Demo-Schrift</b>. Richte einmal deine eigene Handschrift ein (jedes Zeichen bis zu 10×).</span>
          <button className="primary small" onClick={newProfile}>Handschrift einrichten</button>
        </div>
      )}
      {profile && missing.length > 0 && (
        <div className="banner warn">
          <span>
            Noch nicht geschrieben: <b>{missing.slice(0, 20).join(' ')}</b>
            {missing.length > 20 ? ` … (+${missing.length - 20})` : ''} – diese Zeichen kommen gerade aus der Demo-Schrift.
          </span>
          <button className="primary small" onClick={() => setView({ setup: true, focus: missing })}>Jetzt schreiben</button>
        </div>
      )}

      <main>
        <div className="left">
          <Editor text={text} onChange={setText} />
          <SettingsBar w={w} paper={paper} profiles={profiles} profileId={profileId} onW={setW} onPaper={changePaper} onProfile={setProfileId} />
        </div>
        <Preview doc={doc} paper={paper} busy={busy} />
      </main>

      <button className="primary generate" disabled={!doc || !text.trim()} onClick={() => setDialog('export')}>
        Generieren <span>→</span>
      </button>

      {historyList.length > 0 && (
        <section className="history card">
          <h3>Zuletzt generiert</h3>
          {historyList.map((h) => (
            <div key={h.id} className="history-row">
              <button className="ghost small" title="Nochmal öffnen" onClick={() => shareOrDownload([new File([h.blob], h.name)])}>⬇</button>
              <div>
                <div className="h-name">{h.name}</div>
                <small className="muted">
                  {new Date(h.createdAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })} · {h.profileName} · {h.pages} S.
                </small>
              </div>
              <button className="ghost small" title="Entfernen" onClick={async () => { await db.deleteHistory(h.id); setHistoryList(await db.history()); }}>✕</button>
            </div>
          ))}
        </section>
      )}

      <Presence show={dialog === 'export' && !!doc}>
        {doc && <ExportDialog
          doc={doc}
          paper={paper}
          profileName={profile?.name ?? 'Demo-Schrift'}
          inkName={inkName}
          onClose={() => setDialog(null)}
          onDone={async (files, kind) => {
            for (const f of files)
              await db.addHistory({ id: uuid(), name: f.name, kind, createdAt: Date.now(), profileName: profile?.name ?? 'Demo-Schrift', pages: doc.pages.length, blob: f });
            setHistoryList(await db.history());
          }}
        />}
      </Presence>
      <Presence show={dialog === 'help'}>
        <HelpDialog onClose={() => setDialog(null)} />
      </Presence>
      <Presence show={dialog === 'codes' && access?.role === 'master'}>
        {access?.role === 'master' && <CodesDialog access={access} onClose={() => setDialog(null)} />}
      </Presence>
      <Presence show={dialog === 'name'}>
        <NameDialog
          initial={profiles.length ? `Handschrift ${profiles.length + 1}` : 'Meine Handschrift'}
          onCancel={() => setDialog(null)}
          onOk={createProfile}
        />
      </Presence>
    </div>
  );
}

function NameDialog({ initial, onOk, onCancel }: { initial: string; onOk: (name: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(initial);
  return (
    <div className="modal-back" onClick={onCancel}>
      <form
        className="modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onOk(name.trim());
        }}
      >
        <h2>Neue Handschrift</h2>
        <p className="muted">Gib ihr einen Namen – z.B. deinen eigenen. Freunde legen auf ihrem Gerät ihre eigene an.</p>
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
        <button className="primary big" type="submit" disabled={!name.trim()}>
          Los geht’s – Zeichen schreiben <span>→</span>
        </button>
        <button type="button" className="secondary" onClick={onCancel}>Abbrechen</button>
      </form>
    </div>
  );
}
