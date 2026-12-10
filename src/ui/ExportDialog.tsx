// "Wohin damit?": GoodNotes / PDF / PNG. The file is prepared as soon as a format is
// picked, so the tap on "In GoodNotes öffnen" can open the share sheet right away
// (Safari only allows that directly inside a tap).
import { useEffect, useState } from 'react';
import type { RenderedDocument } from '../core/model';
import type { PaperSettings } from '../core/paper';
import { safeFileName } from '../core/text/parse';
import { canShareFiles, download, shareOrDownload, stamp } from './share';

export type Kind = 'goodnotes' | 'pdf' | 'png';

interface Props {
  doc: RenderedDocument;
  paper: PaperSettings;
  profileName: string;
  inkName: string;
  onClose: () => void;
  onDone: (files: File[], kind: Kind) => void;
}

export function ExportDialog({ doc, paper, profileName, inkName, onClose, onDone }: Props) {
  const [kind, setKind] = useState<Kind>('goodnotes');
  const [transparent, setTransparent] = useState(false);
  const [files, setFiles] = useState<File[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const share = canShareFiles();
  const base = `${safeFileName(doc.title)} - ${stamp()}`;

  useEffect(() => {
    let cancelled = false;
    setFiles(null);
    setError(null);
    (async () => {
      try {
        // pdf-lib & co. are only loaded when something is exported
        const { buildGoodNotes, buildPdf, buildPngs } = await import('./exporters');
        let out: File[];
        if (kind === 'goodnotes') out = [new File([await buildGoodNotes(doc, paper)], `${base}.goodnotes`, { type: 'application/octet-stream' })];
        else if (kind === 'pdf') out = [new File([await buildPdf(doc, paper)], `${base}.pdf`, { type: 'application/pdf' })];
        else {
          const pngs = await buildPngs(doc, paper, transparent);
          out = pngs.map((b, i) => new File([b], pngs.length > 1 ? `${base} - Seite ${i + 1}.png` : `${base}.png`, { type: 'image/png' }));
        }
        if (!cancelled) setFiles(out);
      } catch (e) {
        if (!cancelled) setError(String((e as Error).message ?? e));
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, transparent, doc, paper]);

  // iPad/iPhone: share sheet ("In GoodNotes öffnen"); PC: plain download
  const primaryLabel = !share ? 'Runterladen' : kind === 'goodnotes' ? 'In GoodNotes öffnen' : 'Teilen …';

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose} aria-label="Schließen">✕</button>
        <h2>Wohin damit?</h2>
        <p className="muted">
          {doc.pages.length} Seite{doc.pages.length === 1 ? '' : 'n'} · {profileName} · <span className="dot" /> {inkName}
        </p>
        <div className="formats">
          {(['goodnotes', 'pdf', 'png'] as Kind[]).map((k) => (
            <button key={k} className={`format ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)}>
              <span className="icon">{k === 'goodnotes' ? '✍️' : k === 'pdf' ? '📄' : '🖼️'}</span>
              {k === 'goodnotes' ? 'GoodNotes' : k.toUpperCase()}
              <small>{k === 'goodnotes' ? 'echte Tinte' : k === 'pdf' ? 'zum Drucken' : 'als Bild'}</small>
            </button>
          ))}
        </div>
        {kind === 'png' && (
          <label className="toggle">
            <input type="checkbox" checked={transparent} onChange={(e) => setTransparent(e.target.checked)} />
            Ohne Papier (durchsichtig) – zum Einfügen auf eine bestehende Seite
          </label>
        )}
        {error && <div className="warn">Fehler: {error}</div>}
        <button
          className="primary big"
          disabled={!files}
          onClick={async () => {
            if (!files) return;
            const r = await shareOrDownload(files, share);
            if (r !== 'cancelled') {
              onDone(files, kind);
              setStatus(
                r === 'shared'
                  ? 'Geteilt ✓'
                  : kind === 'goodnotes'
                    ? 'Heruntergeladen ✓ – am iPad: Dateien-App → Datei antippen → Teilen → GoodNotes.'
                    : 'Heruntergeladen ✓',
              );
            }
          }}
        >
          {files ? primaryLabel : 'Wird erstellt …'} <span>→</span>
        </button>
        {share && (
          <button className="secondary" disabled={!files} onClick={() => files?.forEach((f) => download(f))}>
            ⬇ Runterladen <small>in deinen Download-Ordner</small>
          </button>
        )}
        {status && <div className="ok">{status}</div>}
        {kind === 'goodnotes' && (
          <p className="hint">
            GoodNotes legt daraus ein neues Notizbuch an. Mit dem Lasso kannst du alles in dein eigenes Heft kopieren.
          </p>
        )}
      </div>
    </div>
  );
}
