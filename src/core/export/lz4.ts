// LZ4 block compression plus Apple's libcompression framing ("bv41" ... "bv4$"),
// which is how GoodNotes stores stroke geometry.

const MINMATCH = 4;
const LASTLITERALS = 5;
const MFLIMIT = 12;

function read32(b: Uint8Array, i: number): number {
  return (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
}

export function lz4CompressBlock(src: Uint8Array): Uint8Array {
  const n = src.length;
  const out = new Uint8Array(n + Math.ceil(n / 255) + 32);
  let op = 0;
  let anchor = 0;

  const emitLen = (len: number) => {
    while (len >= 255) {
      out[op++] = 255;
      len -= 255;
    }
    out[op++] = len;
  };

  if (n >= MFLIMIT + 1) {
    const table = new Int32Array(1 << 16).fill(-1);
    const limit = n - MFLIMIT;
    let ip = 0;
    while (ip < limit) {
      const seq = read32(src, ip);
      const h = Math.imul(seq, 2654435761) >>> 16;
      const ref = table[h];
      table[h] = ip;
      if (ref >= 0 && ip - ref < 65536 && read32(src, ref) === seq) {
        let mlen = MINMATCH;
        const maxM = n - LASTLITERALS - ip;
        while (mlen < maxM && src[ref + mlen] === src[ip + mlen]) mlen++;
        const lit = ip - anchor;
        const tokenPos = op++;
        let token = Math.min(lit, 15) << 4;
        if (lit >= 15) emitLen(lit - 15);
        out.set(src.subarray(anchor, ip), op);
        op += lit;
        const off = ip - ref;
        out[op++] = off & 255;
        out[op++] = off >> 8;
        const ml = mlen - MINMATCH;
        token |= Math.min(ml, 15);
        if (ml >= 15) emitLen(ml - 15);
        out[tokenPos] = token;
        ip += mlen;
        anchor = ip;
      } else {
        ip++;
      }
    }
  }
  const lit = n - anchor;
  const tokenPos = op++;
  out[tokenPos] = Math.min(lit, 15) << 4;
  if (lit >= 15) emitLen(lit - 15);
  out.set(src.subarray(anchor, n), op);
  op += lit;
  return out.slice(0, op);
}

export function lz4DecompressBlock(src: Uint8Array, rawSize: number): Uint8Array {
  const out = new Uint8Array(rawSize);
  let ip = 0;
  let op = 0;
  while (ip < src.length) {
    const token = src[ip++];
    let lit = token >> 4;
    if (lit === 15) {
      let b;
      do {
        b = src[ip++];
        lit += b;
      } while (b === 255);
    }
    out.set(src.subarray(ip, ip + lit), op);
    ip += lit;
    op += lit;
    if (ip >= src.length) break;
    const off = src[ip] | (src[ip + 1] << 8);
    ip += 2;
    let ml = token & 15;
    if (ml === 15) {
      let b;
      do {
        b = src[ip++];
        ml += b;
      } while (b === 255);
    }
    ml += MINMATCH;
    for (let k = 0; k < ml; k++) out[op + k] = out[op - off + k];
    op += ml;
  }
  return out;
}

const tag = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

function u32(v: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, v, true);
  return b;
}

/** Apple framed LZ4: what NSData.compressed(using: .lz4) produces. */
export function appleLz4(raw: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [];
  const BLOCK = 65536;
  for (let o = 0; o < raw.length || (o === 0 && raw.length === 0); o += BLOCK) {
    const chunk = raw.subarray(o, Math.min(raw.length, o + BLOCK));
    const c = lz4CompressBlock(chunk);
    parts.push(tag('bv41'), u32(chunk.length), u32(c.length), c);
    if (raw.length === 0) break;
  }
  parts.push(tag('bv4$'));
  const n = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(n);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

export function appleLz4Decode(b: Uint8Array): Uint8Array {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const parts: Uint8Array[] = [];
  let i = 0;
  while (i + 4 <= b.length) {
    const t = String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
    i += 4;
    if (t === 'bv4$') break;
    if (t === 'bv41') {
      const raw = dv.getUint32(i, true);
      const comp = dv.getUint32(i + 4, true);
      i += 8;
      parts.push(lz4DecompressBlock(b.subarray(i, i + comp), raw));
      i += comp;
    } else if (t === 'bv4-') {
      const raw = dv.getUint32(i, true);
      i += 4;
      parts.push(b.slice(i, i + raw));
      i += raw;
    } else throw new Error(`unknown LZ4 frame tag ${t}`);
  }
  const n = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(n);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}
