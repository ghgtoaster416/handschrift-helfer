// Where this device keeps its access: the master key pair (IndexedDB, private key not
// readable) or the code it was let in with (localStorage), plus the master's list of codes.
import { newMasterKeys } from './codes';

const DB = 'handschrift-helfer-zugang';
const CODE = 'hh.access.code';
const ISSUED = 'hh.access.issued';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction('kv', mode);
    const req = fn(t.objectStore('kv'));
    t.oncomplete = () => resolve(req.result as T);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

type Stored = CryptoKeyPair | { jwk: { privateKey: JsonWebKey; publicKey: JsonWebKey } };

export async function loadMasterKeys(): Promise<CryptoKeyPair | null> {
  try {
    const v = await idb<Stored | undefined>('readonly', (s) => s.get('master'));
    if (!v) return null;
    if ('jwk' in v) {
      const alg = { name: 'ECDSA', namedCurve: 'P-256' };
      return {
        privateKey: await crypto.subtle.importKey('jwk', v.jwk.privateKey, alg, false, ['sign']),
        publicKey: await crypto.subtle.importKey('jwk', v.jwk.publicKey, alg, true, ['verify']),
      };
    }
    return v;
  } catch {
    return null;
  }
}

export async function createMasterKeys(): Promise<CryptoKeyPair> {
  const keys = await newMasterKeys(false);
  try {
    await idb('readwrite', (s) => s.put(keys, 'master'));
  } catch {
    // browsers that cannot store keys: keep them as JWK instead
    const k = await newMasterKeys(true);
    const jwk = { privateKey: await crypto.subtle.exportKey('jwk', k.privateKey), publicKey: await crypto.subtle.exportKey('jwk', k.publicKey) };
    await idb('readwrite', (s) => s.put({ jwk }, 'master'));
    return k;
  }
  navigator.storage?.persist?.().catch(() => {});
  return keys;
}

export const storedCode = () => localStorage.getItem(CODE);
export const storeCode = (code: string) => localStorage.setItem(CODE, code);
export const forgetCode = () => localStorage.removeItem(CODE);

export interface IssuedCode {
  id: string;
  name: string;
  issued: number;
  days: number;
  link: string;
}

export function issuedCodes(): IssuedCode[] {
  try {
    return JSON.parse(localStorage.getItem(ISSUED) ?? '[]');
  } catch {
    return [];
  }
}

export function rememberIssued(c: IssuedCode) {
  localStorage.setItem(ISSUED, JSON.stringify([c, ...issuedCodes()].slice(0, 200)));
}
