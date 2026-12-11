// .goodnotes writer: real, editable GoodNotes ink.
//
// The format is undocumented. Facts used here come from public reverse-engineering work:
//  - InkLift (MIT, github.com/yellowHatpro/InkLift): write path verified on GoodNotes 7.1.18
//  - inkterop (MIT, github.com/wakeupnemo/inkterop): pen styles, events journal, page model
//  - parser-for-goodnotes (MIT, github.com/Kaih1825/parser-for-goodnotes): public samples
// See docs/goodnotes-format.md for what each record means and how sure we are.
import { zipSync } from 'fflate';
import type { PageStroke, RenderedPage } from '../model';
import { makeRng, uuid as makeUuid, type Rng } from '../rng';
import { midpointQuads } from '../pens';
import { appleLz4 } from './lz4';
import { Proto, concat } from './proto';

/** GoodNotes page units per PDF point (834.24 units for the 455.04 pt standard page). */
export const GN_PER_PT = 132 / 72;
/** Constants copied from documents written by GoodNotes 7.1 (identify the writing "device"). */
const DEVICE_TAG = 1184897455800006800n;
const APP_TAG = 5381;
const SCHEMA = 24;
/** Present in the doc-created record of independent real exports: looks like a built-in id. */
const DOC_AUX_UUID = '5A53E89E-F4C2-4548-8DD3-E9DF9FB4592E';
/** Built-in GoodNotes paper id used by the "standard" paper in every public sample. */
const PAPER_ID = 'CC365888-75C9-5DBF-B1D4-A7E8E0AD3B7F_standard_1_2';
/** GoodNotes takes the paper colour from the name suffix ("… - Yellow" in a real Mac file),
 *  not from the background PDF: a dark PDF named "- White" shows up white. */
export type GoodNotesPaperColor = 'White' | 'Yellow' | 'Dark';
/** Opaque value shared by the page-link (105) and page-view (104) records of real files. */
const PAGE_LINK_HASH = 15688314944944363575n;

export interface GoodNotesOptions {
  title: string;
  /** page size in pt; must equal the background PDF's MediaBox */
  pageWidth: number;
  pageHeight: number;
  pages: RenderedPage[];
  /** one-page PDF used as paper background for every page */
  backgroundPdf: Uint8Array;
  thumbnailJpeg?: Uint8Array;
  /** colour name GoodNotes uses for the paper (default White) */
  paperColor?: GoodNotesPaperColor;
  /** test files only: full paper name */
  paperNameOverride?: string;
  /** for reproducible tests */
  seed?: number;
  now?: number;
}

const enc = new TextEncoder();

/** uuid with the last hex group decremented by one: GoodNotes' page entity = content - 1. */
export function predecessorUuid(u: string): string {
  const head = u.slice(0, 24);
  const tail = BigInt('0x' + u.slice(24)) - 1n;
  return head + tail.toString(16).toUpperCase().padStart(12, '0');
}

function clock(version: number, nonce: number): Proto {
  return new Proto().varint(1, version).varint(2, nonce);
}

// ---------------------------------------------------------------- geometry

/**
 * Constant-width ("ball pen") geometry in GoodNotes' "tpl" container:
 * signature vuA(v)A(S(uu))A(S(uuuu))vA(f) = version, width, pen-down flags,
 * start point, then quadratic segments (control, end), version, empty array.
 */
export function tplConstantWidth(widthGn: number, pts: { x: number; y: number }[]): Uint8Array {
  const q = midpointQuads(pts);
  const sig = enc.encode('vuA(v)A(S(uu))A(S(uuuu))vA(f)\0');
  const n = q.segs.length;
  const body = new DataView(new ArrayBuffer(2 + 4 + 4 + 2 * (n + 1) + 4 + 8 + 4 + 16 * n + 2 + 4));
  let o = 0;
  const u16 = (v: number) => {
    body.setUint16(o, v, true);
    o += 2;
  };
  const u32 = (v: number) => {
    body.setUint32(o, v, true);
    o += 4;
  };
  const f32 = (v: number) => {
    body.setFloat32(o, v, true);
    o += 4;
  };
  u16(2);
  f32(widthGn);
  u32(n + 1);
  u16(0);
  for (let i = 0; i < n; i++) u16(1);
  u32(1);
  f32(q.start.x);
  f32(q.start.y);
  u32(n);
  for (const s of q.segs) {
    f32(s.c.x);
    f32(s.c.y);
    f32(s.e.x);
    f32(s.e.y);
  }
  u16(1);
  u32(0);
  const size = 8 + sig.length + body.byteLength;
  const head = new Uint8Array(8);
  head.set(enc.encode('tpl\0'), 0);
  new DataView(head.buffer).setUint32(4, size, true);
  return concat([head, sig, new Uint8Array(body.buffer)]);
}

// ---------------------------------------------------------------- page stream

interface WrittenStroke {
  eventId: string;
  itemId: string;
  clockNonce: number;
}

function strokePair(
  s: PageStroke,
  index: number,
  rng: Rng,
): { bytes: Uint8Array; info: WrittenStroke } {
  const eventId = makeUuid(rng);
  const itemId = makeUuid(rng);
  const nonce = rng.int(0xffffffff);
  const pts = s.points.map((p) => ({ x: p.x * GN_PER_PT, y: p.y * GN_PER_PT }));
  // Pressure pens are not reproducible yet (their tpl layout is only partly decoded):
  // write them as constant-width ink with the stroke's mean width.
  const meanW = s.points.reduce((a, p) => a + p.w, 0) / Math.max(1, s.points.length);
  const width = (s.pen === 'ballpoint' || s.pen === 'highlighter' ? s.width : meanW) * GN_PER_PT;
  const geom = appleLz4(tplConstantWidth(Math.max(0.3, width), pts));

  const header = new Proto()
    .string(1, eventId)
    .message(2, clock(2, nonce))
    .string(6, itemId)
    .varint(8, DEVICE_TAG)
    .varint(9, 3653600 + index)
    .varint(14, APP_TAG)
    .varint(16, SCHEMA);

  const color = new Proto().float(1, s.color.r).float(2, s.color.g).float(3, s.color.b).float(4, s.color.a);
  const inner = new Proto().string(1, eventId).bytes(2, geom).message(4, color);
  if (s.pen === 'highlighter') inner.varint(5, 1);
  inner
    .bytes(6, new Uint8Array())
    .message(7, new Proto().message(1, clock(index + 1, rng.int(0xffffffff))))
    .bytes(9, new Uint8Array())
    .message(15, clock(2, nonce))
    .bytes(20, new Uint8Array())
    .varint(21, SCHEMA);
  const payload = new Proto().message(7, inner);
  return { bytes: concat([header.record(), payload.record()]), info: { eventId, itemId, clockNonce: nonce } };
}

// ---------------------------------------------------------------- events journal

/** index.events.pb: records of {1: entity uuid, <event field>: event body}. */
class Journal {
  private out: Uint8Array[] = [];
  constructor(private rng: Rng) {}
  add(entity: string, field: number, body: Proto) {
    this.out.push(new Proto().string(1, entity).message(field, body).record());
  }
  nonce() {
    return this.rng.int(0xffffffff);
  }
  bytes() {
    return concat(this.out);
  }
}

// ---------------------------------------------------------------- document

export function writeGoodNotes(o: GoodNotesOptions): Uint8Array {
  const rng = makeRng(o.seed ?? Math.floor(Math.random() * 2 ** 31));
  const now = o.now ?? Date.now();
  const docId = makeUuid(rng);
  const attId = makeUuid(rng);
  const paperId = makeUuid(rng);
  const W = o.pageWidth * GN_PER_PT;
  const H = o.pageHeight * GN_PER_PT;
  const k = W / 834.24; // margins of the standard paper, scaled

  const pages = (o.pages.length ? o.pages : [{ strokes: [] }]).map((page) => {
    const contentId = makeUuid(rng);
    // ensure the decrement never borrows past the last group
    const fixed = contentId.slice(0, 24) + 'A' + contentId.slice(25);
    return { page, contentId: fixed, entityId: predecessorUuid(fixed) };
  });

  const files: Record<string, Uint8Array> = {};
  const notesIndex: Uint8Array[] = [];
  const searchIndex: Uint8Array[] = [];
  const written: WrittenStroke[][] = [];

  pages.forEach(({ page, contentId }) => {
    const pairs = page.strokes.map((s, i) => strokePair(s, i, rng));
    files[`notes/${contentId}`] = concat(pairs.map((p) => p.bytes));
    files[`search/${contentId}`] = Uint8Array.from([0x04, 0x10, 0x01, 0x1a, 0x00]);
    written.push(pairs.map((p) => p.info));
    notesIndex.push(new Proto().string(1, contentId).string(2, `notes/${contentId}`).record());
    searchIndex.push(new Proto().string(1, contentId).string(2, `search/${contentId}`).record());
  });
  searchIndex.push(new Proto().string(1, attId).string(2, `search/${attId}`).varint(3, 1).record());

  // ---- events journal (the document's source of truth at import)
  const j = new Journal(rng);
  // document created (field order as in real files)
  {
    const p = new Proto()
      .string(1, docId)
      .message(2, new Proto().string(1, o.title).message(2, clock(1, j.nonce())))
      .message(3, new Proto().string(1, DOC_AUX_UUID).message(2, clock(2, j.nonce())))
      .message(6, new Proto().string(1, 'P').message(2, clock(1, j.nonce())))
      .message(7, new Proto().string(1, DOC_AUX_UUID).message(2, clock(2, j.nonce())))
      .string(9, 'auto')
      .double(10, now)
      .string(11, makeUuid(rng))
      .varint(13, DEVICE_TAG)
      .varint(14, now)
      .bytes(17, new Uint8Array())
      .bytes(18, new Uint8Array())
      .message(19, new Proto().message(2, clock(1, j.nonce())))
      .varint(20, SCHEMA);
    j.add(docId, 30, p);
  }

  // attachment added (the paper PDF)
  j.add(
    attId,
    6,
    new Proto()
      .string(1, attId)
      .string(2, attId)
      .varint(5, o.backgroundPdf.length)
      .string(6, docId)
      .double(10, now)
      .string(11, makeUuid(rng))
      .message(12, new Proto().varint(1, 1).varint(2, 1))
      .varint(14, DEVICE_TAG)
      .varint(15, now + 1)
      .varint(16, SCHEMA),
  );

  // paper definition: page size + margins
  j.add(
    paperId,
    2,
    new Proto()
      .string(1, docId)
      .string(2, paperId)
      .string(4, attId)
      .varint(5, 1)
      .varint(6, 1)
      .message(8, new Proto().float(1, W).float(2, H))
      .string(9, o.paperNameOverride ?? `${PAPER_ID} - ${o.paperColor ?? 'White'}`)
      .double(10, now)
      .string(11, makeUuid(rng))
      .message(12, new Proto().message(2, clock(1, j.nonce())))
      .message(13, new Proto().varint(1, 1).message(2, clock(1, j.nonce())))
      .varint(15, DEVICE_TAG)
      .varint(16, now + 2)
      .message(17, new Proto().varint(1, 1).message(2, clock(1, j.nonce())))
      .message(
        18,
        new Proto()
          .message(
            1,
            new Proto()
              .message(1, new Proto().float(1, 44 * k).float(2, 58.6667 * k))
              .message(2, new Proto().float(1, W - 88 * k).float(2, H - 117.333 * k)),
          )
          .float(2, 28.4167 * k)
          .float(3, 0.916667)
          .varint(5, 1),
      )
      .message(19, new Proto().message(2, clock(1, j.nonce())))
      .varint(21, SCHEMA),
  );

  let seq = now + 3;
  const orderKey = (i: number) => `4ES6${String.fromCharCode(82 + i)}`; // "4ES6R", "4ES6S", ...

  pages.forEach(({ entityId }, i) => {
    j.add(
      entityId,
      54,
      new Proto()
        .string(1, docId)
        .string(2, entityId)
        .message(3, new Proto().string(1, paperId).message(2, clock(1, j.nonce())))
        .message(4, new Proto().string(1, orderKey(i)).message(2, clock(1, j.nonce())))
        .double(10, now)
        .string(11, makeUuid(rng))
        .varint(13, DEVICE_TAG)
        .varint(14, seq++)
        .varint(15, SCHEMA)
        .message(
          17,
          new Proto()
            .message(
              1,
              new Proto().message(
                2,
                new Proto()
                  .message(1, new Proto().float(1, 0.866667).float(2, 0.866667).float(3, 0.866667).float(4, 1))
                  .message(2, new Proto().float(1, 1).float(2, 1).float(3, 1).float(4, 1)),
              ),
            )
            .message(2, clock(1, j.nonce())),
        ),
    );
  });

  pages.forEach(({ contentId }, i) => {
    j.add(
      contentId,
      102,
      new Proto()
        .string(1, contentId)
        .double(10, now)
        .string(11, makeUuid(rng))
        .varint(13, DEVICE_TAG)
        .varint(14, seq++)
        .varint(15, SCHEMA)
        .string(16, docId),
    );
    // per-page item version vector: one entry per stroke item
    const vv = new Proto().string(1, contentId);
    for (const w of written[i]) vv.message(2, new Proto().string(1, w.itemId).message(2, clock(2, w.clockNonce)));
    vv.double(10, now).string(11, makeUuid(rng)).varint(13, DEVICE_TAG).varint(14, seq++).varint(15, 25).string(16, docId);
    j.add(contentId, 106, vv);
  });

  j.add(
    attId,
    105,
    new Proto()
      .string(2, docId)
      .string(3, attId)
      .double(10, now)
      .string(11, makeUuid(rng))
      .varint(13, DEVICE_TAG)
      .varint(14, seq++)
      .varint(15, SCHEMA),
  );

  pages.forEach(({ contentId }, i) => {
    j.add(
      contentId,
      105,
      new Proto()
        .varint(1, i + 1)
        .string(2, docId)
        .string(4, contentId)
        .varint(5, PAGE_LINK_HASH)
        .string(6, 'auto')
        .double(10, now)
        .string(11, makeUuid(rng))
        .varint(13, DEVICE_TAG)
        .varint(14, seq++)
        .varint(15, SCHEMA),
    );
    j.add(
      contentId,
      104,
      new Proto()
        .string(1, docId)
        .string(2, contentId)
        .double(10, now)
        .string(11, makeUuid(rng))
        .varint(12, PAGE_LINK_HASH)
        .string(13, 'auto')
        .string(15, makeUuid(rng))
        .varint(17, DEVICE_TAG)
        .varint(18, seq++)
        .varint(19, SCHEMA),
    );
  });

  // ---- container, in the member order GoodNotes itself uses
  const ordered: Record<string, Uint8Array> = {};
  ordered['document.info.pb'] = new Uint8Array();
  ordered['index.search.pb'] = concat(searchIndex);
  ordered['index.notes.pb'] = concat(notesIndex);
  for (const { contentId } of pages) ordered[`search/${contentId}`] = files[`search/${contentId}`];
  ordered[`search/${attId}`] = Uint8Array.from([0x04, 0x10, 0x01, 0x1a, 0x00]);
  for (const { contentId } of pages) ordered[`notes/${contentId}`] = files[`notes/${contentId}`];
  ordered['index.events.pb'] = j.bytes();
  if (o.thumbnailJpeg) ordered['thumbnail.jpg'] = o.thumbnailJpeg;
  ordered['index.attachments.pb'] = new Proto().string(1, attId).string(2, `attachments/${attId}`).record();
  ordered[`attachments/${attId}`] = o.backgroundPdf;
  ordered['schema.pb'] = new Proto().varint(1, 25).finish();
  return zipSync(ordered, { level: 6, mtime: new Date(now) });
}
