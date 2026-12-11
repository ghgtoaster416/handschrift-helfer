// Access codes ("Zugangscodes"). The master device signs each code with its own key
// (ECDSA P-256 via WebCrypto; the private key never leaves the device). The app trusts
// a code when its signature is valid and the signing key's fingerprint is one of the
// masters in config.ts. Generation, revocation and expiry are checked on every start.
//
// Layout of a code (bytes, then base64url with the prefix "HH1."):
//   version(1) generation(2) id(6) issued-day(4) valid-days(2) name-length(1) name(utf8)
//   master public key (65, uncompressed P-256) signature (64, r||s over everything before)

export interface Trust {
  masters: string[];
  generation: number;
  revoked: string[];
}

export interface Invite {
  gen: number;
  /** short id, shown to the master for blocking a code */
  id: string;
  /** day number (days since 1970) the code was made */
  issued: number;
  /** 0 = no end date */
  days: number;
  name: string;
  /** fingerprint of the master that signed it */
  master: string;
}

export type Verdict =
  | { ok: true; invite: Invite }
  | { ok: false; reason: 'format' | 'signature' | 'unknown-master' | 'old' | 'revoked' | 'expired'; invite?: Invite };

const PREFIX = 'HH1.';
const EC: EcKeyImportParams = { name: 'ECDSA', namedCurve: 'P-256' };
const SIG: EcdsaParams = { name: 'ECDSA', hash: 'SHA-256' };
// Crockford base32: no I, L, O, U (nothing to confuse when reading it out)
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export const dayNumber = (now = Date.now()) => Math.floor(now / 86_400_000);

function base32(bytes: Uint8Array): string {
  let out = '';
  let bits = 0;
  let val = 0;
  for (const b of bytes) {
    val = ((val << 8) | b) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      out += B32[(val >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) out += B32[(val << (5 - bits)) & 31];
  return out;
}

/** "abcd efgh-ijkl" -> "ABCD-EFGH-1JK1" style normal form for comparing fingerprints and ids */
export function normalizeId(s: string): string {
  const t = s.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V');
  return t.match(/.{1,4}/g)?.join('-') ?? '';
}

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function unb64url(s: string): Uint8Array | null {
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

const buf = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

/** Master-Kennung: the first 80 bits of SHA-256 of the raw public key, as XXXX-XXXX-XXXX-XXXX */
export async function fingerprint(rawPublicKey: Uint8Array): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', buf(rawPublicKey)));
  return normalizeId(base32(h.slice(0, 10)));
}

export async function publicKeyBytes(keys: CryptoKeyPair): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey));
}

export async function createInvite(keys: CryptoKeyPair, o: { name: string; days: number; generation: number; now?: number }): Promise<string> {
  const pub = await publicKeyBytes(keys);
  let name = new TextEncoder().encode(o.name.trim());
  while (name.length > 40) name = new TextEncoder().encode([...new TextDecoder().decode(name)].slice(0, -1).join(''));
  const id = crypto.getRandomValues(new Uint8Array(6));
  const body = new Uint8Array(1 + 2 + 6 + 4 + 2 + 1 + name.length + 65);
  const dv = new DataView(body.buffer);
  let p = 0;
  body[p++] = 1;
  dv.setUint16(p, o.generation);
  p += 2;
  body.set(id, p);
  p += 6;
  dv.setUint32(p, dayNumber(o.now));
  p += 4;
  dv.setUint16(p, Math.max(0, Math.min(65535, Math.round(o.days))));
  p += 2;
  body[p++] = name.length;
  body.set(name, p);
  p += name.length;
  body.set(pub, p);
  const sig = new Uint8Array(await crypto.subtle.sign(SIG, keys.privateKey, buf(body)));
  const all = new Uint8Array(body.length + sig.length);
  all.set(body);
  all.set(sig, body.length);
  return PREFIX + b64url(all);
}

/** finds the code in a pasted link ("…#invite=HH1.…") or text */
export function extractCode(input: string): string | null {
  const re = /HH1\.[A-Za-z0-9_-]{100,}/;
  // as written; else with line breaks removed (a code wrapped over several lines)
  const m = re.exec(input) ?? re.exec(input.replace(/\s+/g, ''));
  return m ? m[0] : null;
}

export async function verifyInvite(input: string, trust: Trust, now = Date.now()): Promise<Verdict> {
  const code = extractCode(input);
  const bytes = code ? unb64url(code.slice(PREFIX.length)) : null;
  if (!bytes || bytes.length < 1 + 2 + 6 + 4 + 2 + 1 + 65 + 64 || bytes[0] !== 1) return { ok: false, reason: 'format' };
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const nameLen = bytes[15];
  const end = 16 + nameLen + 65;
  if (bytes.length !== end + 64) return { ok: false, reason: 'format' };
  const pub = bytes.slice(16 + nameLen, end);
  const invite: Invite = {
    gen: dv.getUint16(1),
    id: normalizeId(base32(bytes.slice(3, 9))),
    issued: dv.getUint32(9),
    days: dv.getUint16(13),
    name: new TextDecoder().decode(bytes.slice(16, 16 + nameLen)),
    master: await fingerprint(pub),
  };
  let good = false;
  try {
    const key = await crypto.subtle.importKey('raw', buf(pub), EC, false, ['verify']);
    good = await crypto.subtle.verify(SIG, key, buf(bytes.slice(end)), buf(bytes.slice(0, end)));
  } catch {
    good = false;
  }
  if (!good) return { ok: false, reason: 'signature' };
  if (!trust.masters.map(normalizeId).includes(invite.master)) return { ok: false, reason: 'unknown-master', invite };
  if (invite.gen !== trust.generation) return { ok: false, reason: 'old', invite };
  if (trust.revoked.map(normalizeId).includes(invite.id)) return { ok: false, reason: 'revoked', invite };
  if (invite.days && dayNumber(now) > invite.issued + invite.days) return { ok: false, reason: 'expired', invite };
  return { ok: true, invite };
}

export async function newMasterKeys(extractable = false): Promise<CryptoKeyPair> {
  return crypto.subtle.generateKey(EC, extractable, ['sign', 'verify']) as Promise<CryptoKeyPair>;
}

/** last valid day of a code, or null when it never ends */
export const lastDay = (inv: Pick<Invite, 'issued' | 'days'>) => (inv.days ? new Date((inv.issued + inv.days) * 86_400_000) : null);
