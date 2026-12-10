import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { appleLz4, appleLz4Decode, lz4CompressBlock, lz4DecompressBlock } from '../src/core/export/lz4';
import { fieldOf, readFields, readRecords, textOf } from '../src/core/export/proto';
import { GN_PER_PT, predecessorUuid, tplConstantWidth, writeGoodNotes } from '../src/core/export/goodnotes';
import type { RenderedPage } from '../src/core/model';

const blue = { r: 0.07, g: 0.2, b: 0.55, a: 1 };

function samplePages(): RenderedPage[] {
  const wave = (y: number) => Array.from({ length: 40 }, (_, i) => ({ x: 40 + i * 6, y: y + Math.sin(i / 3) * 8, w: 0.85 }));
  return [
    {
      strokes: [
        { pen: 'ballpoint', color: blue, width: 0.85, points: wave(100) },
        { pen: 'highlighter', color: { r: 1, g: 0.9, b: 0.3, a: 1 }, width: 9, points: [{ x: 40, y: 140, w: 9 }, { x: 260, y: 140, w: 9 }] },
      ],
    },
    { strokes: [{ pen: 'ballpoint', color: blue, width: 0.85, points: wave(200) }] },
  ];
}

/** Parses the constant-width tpl layout back into points (test-side decoder). */
function readTpl(b: Uint8Array) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  expect(new TextDecoder().decode(b.subarray(0, 3))).toBe('tpl');
  expect(dv.getUint32(4, true)).toBe(b.length);
  const sigEnd = b.indexOf(0, 8);
  const sig = new TextDecoder().decode(b.subarray(8, sigEnd));
  let o = sigEnd + 1;
  const version = dv.getUint16(o, true);
  const width = dv.getFloat32(o + 2, true);
  o += 6;
  const nFlags = dv.getUint32(o, true);
  o += 4 + nFlags * 2;
  const nStart = dv.getUint32(o, true);
  const start = { x: dv.getFloat32(o + 4, true), y: dv.getFloat32(o + 8, true) };
  o += 4 + nStart * 8;
  const nSeg = dv.getUint32(o, true);
  o += 4;
  const segs = [];
  for (let i = 0; i < nSeg; i++, o += 16)
    segs.push([dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true), dv.getFloat32(o + 12, true)]);
  expect(dv.getUint16(o, true)).toBe(1);
  expect(dv.getUint32(o + 2, true)).toBe(0);
  expect(o + 6).toBe(b.length);
  return { sig, version, width, nFlags, start, segs };
}

describe('lz4', () => {
  it('round-trips compressible and random data', () => {
    const text = new TextEncoder().encode('Hallo GoodNotes! '.repeat(500));
    const rnd = Uint8Array.from({ length: 5000 }, (_, i) => (i * 2654435761) >>> 24);
    for (const d of [text, rnd, new Uint8Array(3), new Uint8Array(0)]) {
      const c = lz4CompressBlock(d);
      expect(lz4DecompressBlock(c, d.length)).toEqual(d);
      expect(appleLz4Decode(appleLz4(d))).toEqual(d);
    }
    expect(lz4CompressBlock(text).length).toBeLessThan(text.length / 5);
  });
  it('uses Apple framing', () => {
    const f = appleLz4(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]));
    expect(new TextDecoder().decode(f.subarray(0, 4))).toBe('bv41');
    expect(new TextDecoder().decode(f.subarray(f.length - 4))).toBe('bv4$');
  });
});

describe('tpl geometry', () => {
  it('encodes the ballpoint layout InkLift verified', () => {
    const pts = [{ x: 0, y: 0 }, { x: 10, y: 5 }, { x: 20, y: 0 }, { x: 30, y: 5 }];
    const t = readTpl(tplConstantWidth(1.56, pts));
    expect(t.sig).toBe('vuA(v)A(S(uu))A(S(uuuu))vA(f)');
    expect(t.version).toBe(2);
    expect(t.width).toBeCloseTo(1.56, 5);
    expect(t.nFlags).toBe(t.segs.length + 1);
    expect(t.start).toEqual({ x: 0, y: 0 });
    // midpoint quads: control = sample, end = midpoint to the next sample; last ends on the last sample
    expect(t.segs[0]).toEqual([10, 5, 15, 2.5]);
    expect(t.segs[t.segs.length - 1].slice(2)).toEqual([30, 5]);
  });
});

describe('uuid helpers', () => {
  it('derives the page entity uuid (content - 1)', () => {
    expect(predecessorUuid('47C42002-8FC8-521C-80C0-A3C6E11DA9C1')).toBe('47C42002-8FC8-521C-80C0-A3C6E11DA9C0');
    expect(predecessorUuid('6505A239-264D-4A3E-B40D-E79BDDC66C30')).toBe('6505A239-264D-4A3E-B40D-E79BDDC66C2F');
  });
});

describe('.goodnotes writer', () => {
  const bytes = writeGoodNotes({
    title: 'Test',
    pageWidth: 455.04,
    pageHeight: 588.45,
    pages: samplePages(),
    backgroundPdf: new TextEncoder().encode('%PDF-1.7 fake'),
    seed: 42,
    now: 1_786_000_000_000,
  });
  const zip = unzipSync(bytes);
  const names = Object.keys(zip);

  it('has the container members GoodNotes writes', () => {
    for (const n of ['document.info.pb', 'index.search.pb', 'index.notes.pb', 'index.events.pb', 'index.attachments.pb', 'schema.pb'])
      expect(names).toContain(n);
    expect(names.filter((n) => n.startsWith('notes/'))).toHaveLength(2);
    expect(names.filter((n) => n.startsWith('attachments/'))).toHaveLength(1);
    expect(Array.from(zip['schema.pb'])).toEqual([0x08, 0x19]);
  });

  it('writes header/payload stroke pairs that link up', () => {
    const notes = names.filter((n) => n.startsWith('notes/'));
    const recs = readRecords(zip[notes[0]]);
    expect(recs).toHaveLength(4);
    for (let i = 0; i < recs.length; i += 2) {
      const h = readFields(recs[i]);
      const p = readFields(readFields(recs[i + 1]).find((f) => f.no === 7)!.bytes!);
      expect(textOf(fieldOf(p, 1))).toBe(textOf(fieldOf(h, 1)));
      expect(Array.from(fieldOf(p, 15)!.bytes!)).toEqual(Array.from(fieldOf(h, 2)!.bytes!));
      expect(fieldOf(h, 16)!.int).toBe(24n);
      const geom = readTpl(appleLz4Decode(fieldOf(p, 2)!.bytes!));
      expect(geom.segs.length).toBeGreaterThan(0);
    }
    // the highlighter carries field 5 = 1 and its width in GoodNotes units
    const hp = readFields(readFields(recs[3]).find((f) => f.no === 7)!.bytes!);
    expect(fieldOf(hp, 5)!.int).toBe(1n);
    expect(readTpl(appleLz4Decode(fieldOf(hp, 2)!.bytes!)).width).toBeCloseTo(9 * GN_PER_PT, 3);
  });

  it('writes an events journal with paper, pages and links', () => {
    const recs = readRecords(zip['index.events.pb']).map(readFields);
    const kinds = recs.map((r) => r.find((f) => f.no !== 1)!.no);
    expect(kinds.slice(0, 3)).toEqual([30, 6, 2]);
    expect(kinds.filter((k) => k === 54)).toHaveLength(2);
    expect(kinds.filter((k) => k === 106)).toHaveLength(2);
    expect(kinds.filter((k) => k === 104)).toHaveLength(2);
    // paper size in GoodNotes units
    const paper = readFields(recs[2].find((f) => f.no === 2)!.bytes!);
    const size = readFields(fieldOf(paper, 8)!.bytes!);
    expect(size[0].f32).toBeCloseTo(834.24, 1);
    expect(size[1].f32).toBeCloseTo(1078.82, 1);
    // page entity = content - 1, and every content uuid is a notes/ member
    const entities = recs.filter((r) => r.some((f) => f.no === 54)).map((r) => textOf(fieldOf(r, 1))!);
    const links = recs
      .filter((r) => r.some((f) => f.no === 105 && readFields(f.bytes!).some((g) => g.no === 4)))
      .map((r) => textOf(fieldOf(r, 1))!);
    expect(links.map(predecessorUuid)).toEqual(entities);
    for (const l of links) expect(names).toContain(`notes/${l}`);
    // version vector lists each stroke's item id
    const vv = readFields(recs.find((r) => r.some((f) => f.no === 106))!.find((f) => f.no === 106)!.bytes!);
    expect(vv.filter((f) => f.no === 2)).toHaveLength(2);
  });

  it('is deterministic for a fixed seed', () => {
    const again = writeGoodNotes({
      title: 'Test',
      pageWidth: 455.04,
      pageHeight: 588.45,
      pages: samplePages(),
      backgroundPdf: new TextEncoder().encode('%PDF-1.7 fake'),
      seed: 42,
      now: 1_786_000_000_000,
    });
    expect(again).toEqual(bytes);
  });
});
