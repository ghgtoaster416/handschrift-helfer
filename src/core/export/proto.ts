// Minimal protobuf wire-format writer and reader (only what the GoodNotes format needs).

const enc = new TextEncoder();

export class Proto {
  private chunks: number[] = [];

  static varintBytes(v: number | bigint): number[] {
    let x = BigInt(v);
    const out: number[] = [];
    do {
      let b = Number(x & 0x7fn);
      x >>= 7n;
      if (x !== 0n) b |= 0x80;
      out.push(b);
    } while (x !== 0n);
    return out;
  }

  private key(field: number, wt: number) {
    this.chunks.push(...Proto.varintBytes((field << 3) | wt));
  }

  varint(field: number, v: number | bigint): this {
    this.key(field, 0);
    this.chunks.push(...Proto.varintBytes(v));
    return this;
  }

  bytes(field: number, b: Uint8Array): this {
    this.key(field, 2);
    this.chunks.push(...Proto.varintBytes(b.length));
    for (let i = 0; i < b.length; i++) this.chunks.push(b[i]);
    return this;
  }

  string(field: number, s: string): this {
    return this.bytes(field, enc.encode(s));
  }

  message(field: number, m: Proto): this {
    return this.bytes(field, m.finish());
  }

  float(field: number, v: number): this {
    this.key(field, 5);
    const b = new Uint8Array(4);
    new DataView(b.buffer).setFloat32(0, v, true);
    this.chunks.push(...b);
    return this;
  }

  double(field: number, v: number): this {
    this.key(field, 1);
    const b = new Uint8Array(8);
    new DataView(b.buffer).setFloat64(0, v, true);
    this.chunks.push(...b);
    return this;
  }

  finish(): Uint8Array {
    return Uint8Array.from(this.chunks);
  }

  /** varint length prefix + message: the record format of GoodNotes streams */
  record(): Uint8Array {
    const body = this.finish();
    return concat([Uint8Array.from(Proto.varintBytes(body.length)), body]);
  }
}

export function concat(parts: Uint8Array[]): Uint8Array {
  const n = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

// ---------- reader (tests + sample analysis) ----------

export interface Field {
  no: number;
  wt: number;
  int?: bigint;
  bytes?: Uint8Array;
  f32?: number;
  f64?: number;
}

export function readVarint(b: Uint8Array, i: number): [bigint, number] {
  let r = 0n;
  let s = 0n;
  for (;;) {
    const c = b[i++];
    if (c === undefined) throw new Error('truncated varint');
    r |= BigInt(c & 0x7f) << s;
    s += 7n;
    if (!(c & 0x80)) return [r, i];
  }
}

export function readFields(b: Uint8Array): Field[] {
  const out: Field[] = [];
  let i = 0;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  while (i < b.length) {
    const [k, j] = readVarint(b, i);
    i = j;
    const no = Number(k >> 3n);
    const wt = Number(k & 7n);
    if (wt === 0) {
      const [v, j2] = readVarint(b, i);
      i = j2;
      out.push({ no, wt, int: v });
    } else if (wt === 2) {
      const [n, j2] = readVarint(b, i);
      i = j2;
      out.push({ no, wt, bytes: b.subarray(i, i + Number(n)) });
      i += Number(n);
    } else if (wt === 5) {
      out.push({ no, wt, f32: dv.getFloat32(i, true) });
      i += 4;
    } else if (wt === 1) {
      out.push({ no, wt, f64: dv.getFloat64(i, true) });
      i += 8;
    } else throw new Error(`unsupported wire type ${wt}`);
  }
  return out;
}

export function readRecords(b: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = [];
  let i = 0;
  while (i < b.length) {
    const [n, j] = readVarint(b, i);
    out.push(b.subarray(j, j + Number(n)));
    i = j + Number(n);
  }
  return out;
}

export const fieldOf = (fs: Field[], no: number) => fs.find((f) => f.no === no);
export const textOf = (f?: Field) => (f?.bytes ? new TextDecoder().decode(f.bytes) : undefined);
