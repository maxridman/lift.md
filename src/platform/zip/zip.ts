import { crc32 } from "node:zlib";

/*
 * A minimal ZIP writer (stored, no compression) that streams entries one at
 * a time, for bundling files that are already compressed, such as the
 * month's statement PDFs. No dependency: Node's zlib gives the CRC-32. Names
 * are UTF-8 (flag bit 11). No ZIP64: the archive and each entry must stay
 * under 4 GB and 65,535 entries, which `zipStream` checks.
 */

export interface ZipEntry {
  name: string;
  bytes: Uint8Array;
}

const LIMIT = 0xffffffff;
const MAX_ENTRIES = 0xffff;
const UTF8 = 0x0800;
/** 1980-01-01 00:00, the DOS epoch; the archive carries no file times. */
const DOS_DATE = (0 << 9) | (1 << 5) | 1;

function localHeader(name: Uint8Array, crc: number, size: number): Uint8Array {
  const h = new DataView(new ArrayBuffer(30));
  h.setUint32(0, 0x04034b50, true);
  h.setUint16(4, 20, true);
  h.setUint16(6, UTF8, true);
  h.setUint16(8, 0, true);
  h.setUint16(10, 0, true);
  h.setUint16(12, DOS_DATE, true);
  h.setUint32(14, crc, true);
  h.setUint32(18, size, true);
  h.setUint32(22, size, true);
  h.setUint16(26, name.length, true);
  h.setUint16(28, 0, true);
  return concat(new Uint8Array(h.buffer), name);
}

function centralHeader(name: Uint8Array, crc: number, size: number, offset: number): Uint8Array {
  const h = new DataView(new ArrayBuffer(46));
  h.setUint32(0, 0x02014b50, true);
  h.setUint16(4, 20, true);
  h.setUint16(6, 20, true);
  h.setUint16(8, UTF8, true);
  h.setUint16(10, 0, true);
  h.setUint16(12, 0, true);
  h.setUint16(14, DOS_DATE, true);
  h.setUint32(16, crc, true);
  h.setUint32(20, size, true);
  h.setUint32(24, size, true);
  h.setUint16(28, name.length, true);
  h.setUint32(42, offset, true);
  return concat(new Uint8Array(h.buffer), name);
}

function endRecord(count: number, size: number, offset: number): Uint8Array {
  const h = new DataView(new ArrayBuffer(22));
  h.setUint32(0, 0x06054b50, true);
  h.setUint16(8, count, true);
  h.setUint16(10, count, true);
  h.setUint32(12, size, true);
  h.setUint32(16, offset, true);
  return new Uint8Array(h.buffer);
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

/** Makes names unique inside one archive: "a.pdf", "a (2).pdf", ... */
export function uniqueName(name: string, taken: Set<string>): string {
  let candidate = name;
  for (let n = 2; taken.has(candidate.toLowerCase()); n += 1) {
    const dot = name.lastIndexOf(".");
    candidate = dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`;
  }
  taken.add(candidate.toLowerCase());
  return candidate;
}

/**
 * The archive as a stream: each entry is read from `entries` only when the
 * reader wants more, so at most one file is held in memory. An error from
 * `entries` aborts the stream.
 */
export function zipStream(entries: AsyncIterable<ZipEntry>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const central: Uint8Array[] = [];
  const taken = new Set<string>();
  let offset = 0;
  const iterator = entries[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await iterator.next();
      if (next.done) {
        const size = central.reduce((n, c) => n + c.length, 0);
        for (const c of central) controller.enqueue(c);
        controller.enqueue(endRecord(central.length, size, offset));
        controller.close();
        return;
      }
      if (central.length >= MAX_ENTRIES) throw new Error("zip: too many entries");
      const { bytes } = next.value;
      const name = encoder.encode(uniqueName(next.value.name, taken));
      const crc = crc32(bytes);
      const header = localHeader(name, crc, bytes.length);
      if (offset + header.length + bytes.length >= LIMIT) throw new Error("zip: archive over 4 GB");
      central.push(centralHeader(name, crc, bytes.length, offset));
      controller.enqueue(header);
      controller.enqueue(bytes);
      offset += header.length + bytes.length;
    },
    async cancel() {
      await iterator.return?.();
    },
  });
}
