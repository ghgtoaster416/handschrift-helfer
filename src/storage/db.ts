// IndexedDB storage: handwriting profiles and the "recently generated" history.
// Everything stays on this device.
import type { Profile } from '../core/model';

const DB = 'handschrift-helfer';
const VERSION = 1;

export interface HistoryEntry {
  id: string;
  name: string;
  kind: 'goodnotes' | 'pdf' | 'png';
  createdAt: number;
  profileName: string;
  pages: number;
  blob: Blob;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('profiles')) db.createObjectStore('profiles', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('history')) db.createObjectStore('history', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => resolve(req ? (req.result as T) : (undefined as T));
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const db = {
  profiles: () => tx<Profile[]>('profiles', 'readonly', (s) => s.getAll()),
  saveProfile: async (p: Profile) => {
    // ask the browser not to clear the handwriting when storage gets tight / after inactivity
    navigator.storage?.persist?.().catch(() => {});
    await tx('profiles', 'readwrite', (s) => s.put({ ...p, updatedAt: Date.now() }));
  },
  deleteProfile: (id: string) => tx('profiles', 'readwrite', (s) => s.delete(id)),
  history: async () => (await tx<HistoryEntry[]>('history', 'readonly', (s) => s.getAll())).sort((a, b) => b.createdAt - a.createdAt),
  addHistory: async (e: HistoryEntry) => {
    await tx('history', 'readwrite', (s) => s.put(e));
    // keep the last 15
    const all = await db.history();
    for (const old of all.slice(15)) await tx('history', 'readwrite', (s) => s.delete(old.id));
  },
  deleteHistory: (id: string) => tx('history', 'readwrite', (s) => s.delete(id)),
};

// small UI settings live in localStorage
export function loadSetting<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(`hh.${key}`);
    return v ? { ...fallback, ...JSON.parse(v) } : fallback;
  } catch {
    return fallback;
  }
}

export function saveSetting(key: string, value: unknown) {
  try {
    localStorage.setItem(`hh.${key}`, JSON.stringify(value));
  } catch {
    /* private mode: settings are not kept */
  }
}
