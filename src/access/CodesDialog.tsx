// Master only: create access codes for friends and see the ones already made.
import { useState } from 'react';
import { createInvite, lastDay, normalizeId, verifyInvite } from './codes';
import type { Access } from './AccessGate';
import { issuedCodes, rememberIssued, type IssuedCode } from './keystore';

const VALIDITY = [
  { days: 0, label: 'unbegrenzt' },
  { days: 7, label: '7 Tage' },
  { days: 30, label: '30 Tage' },
  { days: 365, label: '1 Jahr' },
];

const date = (d: Date | null) => (d ? d.toLocaleDateString('de-DE') : 'unbegrenzt');

export function CodesDialog({ access, onClose }: { access: Extract<Access, { role: 'master' }>; onClose: () => void }) {
  const [name, setName] = useState('');
  const [days, setDays] = useState(0);
  const [made, setMade] = useState<IssuedCode | null>(null);
  const [list, setList] = useState(issuedCodes);
  const [copied, setCopied] = useState('');
  const base = location.origin + location.pathname;
  const revoked = new Set(access.trust.revoked.map(normalizeId));

  const create = async () => {
    const code = await createInvite(access.keys, { name: name.trim() || 'Freund', days, generation: access.trust.generation });
    const v = await verifyInvite(code, access.trust);
    if (!v.ok && v.reason !== 'unknown-master') return;
    const inv = v.invite!;
    const entry: IssuedCode = { id: inv.id, name: inv.name, issued: inv.issued, days: inv.days, link: `${base}#invite=${code}` };
    rememberIssued(entry);
    setList(issuedCodes());
    setMade(entry);
    setName('');
  };

  const copy = (text: string, what: string) => navigator.clipboard?.writeText(text).then(() => setCopied(what)).catch(() => {});

  const share = async (c: IssuedCode) => {
    const text = `Dein Zugang zum Handschrift-Helfer (${c.name}): einfach antippen ↓`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Handschrift-Helfer', text, url: c.link });
        return;
      } catch {
        // cancelled
      }
    } else copy(c.link, c.id);
  };

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose} aria-label="Schließen">✕</button>
        <h2>🔑 Zugangscodes</h2>
        <p className="muted">Nur wer einen Code von dir hat, kann die App öffnen. Der Code steckt in einem Link – schick ihn per WhatsApp, iMessage oder AirDrop.</p>

        <div className="codes-new">
          <label>Für wen?
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="z.B. Lena" maxLength={30} />
          </label>
          <label>Gültig
            <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {VALIDITY.map((v) => <option key={v.days} value={v.days}>{v.label}</option>)}
            </select>
          </label>
          <button className="primary" onClick={create}>Code erstellen</button>
        </div>

        {made && (
          <div className="code-made">
            <p>Code für <b>{made.name}</b> (ID {made.id}) ist fertig:</p>
            <div className="code-actions">
              <button className="primary" onClick={() => share(made)}>Link teilen</button>
              <button onClick={() => copy(made.link, 'link')}>{copied === 'link' ? '✓ Kopiert' : 'Link kopieren'}</button>
            </div>
          </div>
        )}

        {list.length > 0 && (
          <>
            <h3>Erstellte Codes</h3>
            <div className="codes-list">
              {list.map((c) => (
                <div key={c.id} className={`code-row ${revoked.has(c.id) ? 'off' : ''}`}>
                  <div>
                    <b>{c.name}</b> <small className="muted">ID {c.id}</small>
                    <br />
                    <small className="muted">
                      erstellt {date(new Date(c.issued * 86_400_000))} · gültig bis {date(lastDay(c))}
                      {revoked.has(c.id) ? ' · gesperrt' : ''}
                    </small>
                  </div>
                  <button className="ghost small" onClick={() => share(c)}>{copied === c.id ? '✓' : 'Teilen'}</button>
                </div>
              ))}
            </div>
          </>
        )}

        <h3>Jemanden rauswerfen</h3>
        <p className="hint">
          <b>Einen Code sperren:</b> sag Claude „Code-ID … sperren“. <b>Alle rauswerfen:</b> sag Claude „alle Codes zurücksetzen“ – dann
          brauchen alle einen neuen Code von dir. Beides gilt ab der nächsten Version der App.
        </p>
        <p className="hint">Master-Kennung dieses Geräts: <code>{access.fingerprint}</code></p>
      </div>
    </div>
  );
}
