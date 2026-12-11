// The lock in front of the app: opens for the master device and for valid access codes.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { ACCESS } from './config';
import { fingerprint, normalizeId, publicKeyBytes, verifyInvite, type Invite, type Trust, type Verdict } from './codes';
import { createMasterKeys, forgetCode, loadMasterKeys, storeCode, storedCode } from './keystore';

export type Access = { role: 'master'; fingerprint: string; keys: CryptoKeyPair; trust: Trust } | { role: 'guest'; invite: Invite };

const AccessContext = createContext<Access | null>(null);
export const useAccess = () => useContext(AccessContext);

type State =
  | { phase: 'checking' }
  | { phase: 'open'; access: Access }
  | { phase: 'locked'; message?: string; pendingMaster?: string };

const REASONS: Record<Exclude<Verdict, { ok: true }>['reason'], string> = {
  format: 'Das ist kein gültiger Zugangscode. Bitte kopier den ganzen Link oder Code.',
  signature: 'Dieser Code ist beschädigt oder wurde verändert.',
  'unknown-master': 'Dieser Code stammt nicht vom Besitzer dieser App.',
  old: 'Alle alten Zugangscodes wurden zurückgesetzt. Du brauchst einen neuen Code.',
  revoked: 'Dieser Zugangscode wurde gesperrt.',
  expired: 'Dein Zugangscode ist abgelaufen. Frag nach einem neuen.',
};

/** The owner's hidden way to the master setup: …/handschrift-helfer/#besitzer (friends only see the code field). */
const ownerLink = () => /^#besitzer\b/i.test(location.hash) || new URLSearchParams(location.search).has('besitzer');

async function trust(localMaster: string | null): Promise<Trust> {
  const masters = ACCESS.masters.map(normalizeId);
  // while developing (npm run dev) the device's own key counts as master
  if (import.meta.env.DEV && localMaster) masters.push(localMaster);
  return { masters, generation: ACCESS.generation, revoked: ACCESS.revoked };
}

async function check(): Promise<State> {
  const keys = await loadMasterKeys();
  const fp = keys ? await fingerprint(await publicKeyBytes(keys)) : null;
  const t = await trust(fp);
  // ?gast while developing: behave like a friend's device
  const asGuest = import.meta.env.DEV && new URLSearchParams(location.search).has('gast');

  // 1. a code in the address (link from the master)
  const m = /[#&]invite=([^&]+)/.exec(location.hash);
  if (m) {
    history.replaceState(null, '', location.pathname + location.search);
    const code = decodeURIComponent(m[1]);
    const v = await verifyInvite(code, t);
    if (v.ok) {
      storeCode(code);
      return { phase: 'open', access: { role: 'guest', invite: v.invite } };
    }
    if (!(keys && fp && t.masters.includes(fp))) return { phase: 'locked', message: REASONS[v.reason] };
  }
  // 2. the master device itself
  if (keys && fp && !asGuest) {
    if (t.masters.includes(fp)) {
      if (ownerLink()) history.replaceState(null, '', location.pathname);
      return { phase: 'open', access: { role: 'master', fingerprint: fp, keys, trust: t } };
    }
  }
  // 3. a code this device was let in with before (checked again every time)
  const stored = storedCode();
  if (stored) {
    const v = await verifyInvite(stored, t);
    if (v.ok) return { phase: 'open', access: { role: 'guest', invite: v.invite } };
    forgetCode();
    return { phase: 'locked', message: REASONS[v.reason], pendingMaster: asGuest ? undefined : fp ?? undefined };
  }
  return { phase: 'locked', pendingMaster: asGuest ? undefined : fp ?? undefined };
}

export function AccessGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ phase: 'checking' });
  useEffect(() => {
    const run = () => check().then(setState).catch(() => setState({ phase: 'locked', message: 'Zugang konnte nicht geprüft werden.' }));
    run();
    // a code link opened while the app is already open
    const onHash = () => /invite=/.test(location.hash) && run();
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  if (state.phase === 'checking') return <div className="lock"><div className="lock-card"><p className="muted">Einen Moment …</p></div></div>;
  if (state.phase === 'open') return <AccessContext.Provider value={state.access}>{children}</AccessContext.Provider>;
  return <LockScreen state={state} onOpen={(s) => setState(s)} />;
}

function LockScreen({ state, onOpen }: { state: Extract<State, { phase: 'locked' }>; onOpen: (s: State) => void }) {
  const [input, setInput] = useState('');
  const [message, setMessage] = useState(state.message ?? '');
  const [pending, setPending] = useState(state.pendingMaster ?? '');
  // only on the owner's device (it already has a master key) or via the hidden owner link
  const [showMaster, setShowMaster] = useState(() => !!state.pendingMaster || ownerLink());
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const onHash = () => ownerLink() && setShowMaster(true);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const tryCode = async () => {
    const keys = await loadMasterKeys();
    const fp = keys ? await fingerprint(await publicKeyBytes(keys)) : null;
    const v = await verifyInvite(input, await trust(fp));
    if (v.ok) {
      storeCode(input.trim());
      onOpen({ phase: 'open', access: { role: 'guest', invite: v.invite } });
    } else setMessage(REASONS[v.reason]);
  };

  const setupMaster = async () => {
    const keys = (await loadMasterKeys()) ?? (await createMasterKeys());
    const fp = await fingerprint(await publicKeyBytes(keys));
    setPending(fp);
    // while developing the new key works right away
    if (import.meta.env.DEV) onOpen({ phase: 'open', access: { role: 'master', fingerprint: fp, keys, trust: await trust(fp) } });
  };

  return (
    <div className="lock">
      <div className="lock-card">
        <div className="logo"><span className="mark">✍︎</span> Handschrift-Helfer</div>
        <h2>🔒 Zugang nur mit Code</h2>
        <p className="muted">Diese App ist privat. Du brauchst einen Zugangscode vom Besitzer – meistens als Link, den du einfach antippst.</p>
        <form
          className="lock-form"
          onSubmit={(e) => {
            e.preventDefault();
            tryCode();
          }}
        >
          <textarea value={input} onChange={(e) => setInput(e.target.value)} placeholder="Zugangscode oder Link hier einfügen" rows={3} spellCheck={false} />
          <button className="primary" disabled={!input.trim()}>Öffnen</button>
        </form>
        {message && <p className="lock-error">{message}</p>}

        {showMaster && (
          <div className="lock-master">
            {!pending ? (
              <>
                <p>Richte <b>dieses Gerät</b> als Master ein. Nur der Master kann Zugangscodes erstellen. Mach das am iPad in <b>Safari</b> (dort öffnet auch der Kurzbefehl die App).</p>
                <button onClick={setupMaster}>Dieses Gerät als Master einrichten</button>
              </>
            ) : (
              <>
                <p>Master-Kennung dieses Geräts:</p>
                <div className="fingerprint">{pending}</div>
                <button
                  onClick={() => {
                    navigator.clipboard?.writeText(pending).then(() => setCopied(true)).catch(() => {});
                  }}
                >
                  {copied ? '✓ Kopiert' : 'Kopieren'}
                </button>
                <p className="hint">
                  Schick diese Kennung an Claude. Sobald sie in der App eingetragen ist (neue Version), öffnet sich die App auf diesem
                  Gerät von selbst, und du kannst Zugangscodes für Freunde erstellen.
                </p>
                <button className="ghost" onClick={() => location.reload()}>Nochmal prüfen</button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
