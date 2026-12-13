import { createReadStream } from "node:fs";
import { open } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { createInflateRaw, inflateRawSync } from "node:zlib";

/**
 * Zip pre-scan for uploaded workbooks (docs/SECURITY.md section 7, file
 * handling). An xlsx is a zip: a 10 MB upload can inflate to gigabytes. This
 * reads only the central directory (the sizes each entry declares) and
 * refuses archives with too many entries, an oversized or too highly
 * compressed entry, or too much in total, before anything is inflated.
 * Declared sizes can lie, so each deflated entry is then inflated with a
 * hard output cap (node:zlib maxOutputLength) and must match its declared
 * size: memory never exceeds one entry's cap. Zip64 archives are refused: a
 * workbook within our limits never needs it.
 */

export interface ZipLimits {
  maxEntries: number;
  maxEntryBytes: number;
  maxTotalBytes: number;
  /** Uncompressed / compressed, per entry. */
  maxRatio: number;
}

export type ZipCheck =
  | { ok: true }
  | { ok: false; reason: "not_zip" | "entries" | "entry_size" | "total_size" | "ratio" };

export const WORKBOOK_ZIP_LIMITS: ZipLimits = {
  maxEntries: 500,
  maxEntryBytes: 80 * 1024 * 1024,
  maxTotalBytes: 150 * 1024 * 1024,
  maxRatio: 300,
};

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

export function checkZipArchive(bytes: Uint8Array, limits: ZipLimits): ZipCheck {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end record is in the last 22 + 65535 (comment) bytes.
  let end = -1;
  for (let i = bytes.byteLength - 22; i >= Math.max(0, bytes.byteLength - 22 - 65_535); i -= 1) {
    if (view.getUint32(i, true) === EOCD) {
      end = i;
      break;
    }
  }
  if (end < 0) return { ok: false, reason: "not_zip" };
  const count = view.getUint16(end + 10, true);
  const cdSize = view.getUint32(end + 12, true);
  const cdOffset = view.getUint32(end + 16, true);
  if (count === 0xffff || cdOffset === 0xffffffff) return { ok: false, reason: "entries" };
  if (count > limits.maxEntries) return { ok: false, reason: "entries" };
  if (cdOffset + cdSize > end) return { ok: false, reason: "not_zip" };

  // Pass 1: the sizes each entry declares.
  const entries: { method: number; compressed: number; size: number; local: number }[] = [];
  let p = cdOffset;
  let total = 0;
  for (let n = 0; n < count; n += 1) {
    if (p + 46 > end || view.getUint32(p, true) !== CENTRAL)
      return { ok: false, reason: "not_zip" };
    const entry = {
      method: view.getUint16(p + 10, true),
      compressed: view.getUint32(p + 20, true),
      size: view.getUint32(p + 24, true),
      local: view.getUint32(p + 42, true),
    };
    if (entry.size === 0xffffffff || entry.compressed === 0xffffffff) {
      return { ok: false, reason: "entry_size" };
    }
    if (entry.size > limits.maxEntryBytes) return { ok: false, reason: "entry_size" };
    if (entry.size > 0 && entry.size / Math.max(entry.compressed, 1) > limits.maxRatio) {
      return { ok: false, reason: "ratio" };
    }
    total += entry.size;
    if (total > limits.maxTotalBytes) return { ok: false, reason: "total_size" };
    entries.push(entry);
    p +=
      46 +
      view.getUint16(p + 28, true) +
      view.getUint16(p + 30, true) +
      view.getUint16(p + 32, true);
  }

  // Pass 2: each entry really inflates to what it declares (capped, so a lie costs nothing).
  for (const { method, compressed, size, local } of entries) {
    if (local + 30 > end || view.getUint32(local, true) !== LOCAL)
      return { ok: false, reason: "not_zip" };
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (start + compressed > end) return { ok: false, reason: "not_zip" };
    if (method === 0) {
      if (compressed !== size) return { ok: false, reason: "not_zip" };
      continue;
    }
    if (method !== 8) return { ok: false, reason: "not_zip" };
    try {
      const out = inflateRawSync(bytes.subarray(start, start + compressed), {
        maxOutputLength: Math.max(size, 1),
      });
      if (out.byteLength !== size) return { ok: false, reason: "entry_size" };
    } catch {
      return { ok: false, reason: "entry_size" };
    }
  }
  return { ok: true };
}

/**
 * Limits for a workbook read from disk by the streaming reader (a register
 * file of tens of MB). Only the central directory is read up front, so a
 * file is refused before anything is parsed.
 */
export interface ZipFileLimits {
  maxEntries: number;
  /** Sum of the declared uncompressed sizes. */
  maxTotalBytes: number;
  /** Uncompressed / compressed, per entry and for the whole file. */
  maxRatio: number;
  /** Entries (and files) smaller than this are not held to the ratio: tiny parts compress oddly. */
  ratioFloor?: number;
}

export const STREAM_ZIP_LIMITS: ZipFileLimits = {
  maxEntries: 10_000,
  maxTotalBytes: 1.5 * 1024 * 1024 * 1024,
  maxRatio: 100,
  ratioFloor: 1024 * 1024,
};

const ZIP64_LOCATOR = 0x07064b50;
const ZIP64_END = 0x06064b50;
const MAX_CENTRAL_DIRECTORY = 64 * 1024 * 1024;

class ZipRefused extends Error {
  constructor(readonly reason: Exclude<ZipCheck, { ok: true }>["reason"]) {
    super(reason);
  }
}

function safeNumber(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new ZipRefused("total_size");
  return Number(value);
}

/**
 * checkZipArchive for a file on disk: reads the end record (ZIP64 too) and
 * the central directory with node:fs, checks the declared sizes against
 * `limits`, then inflates each entry as a stream, counting bytes, so an
 * entry that inflates to more than it declares is refused as well. Memory
 * stays at the central directory plus one zlib window.
 */
export async function checkZipFile(path: string, limits: ZipFileLimits): Promise<ZipCheck> {
  try {
    const entries = await readCentralDirectory(path, limits);
    for (const entry of entries) await verifyEntry(path, entry);
    return { ok: true };
  } catch (error) {
    if (error instanceof ZipRefused) return { ok: false, reason: error.reason };
    throw error;
  }
}

interface FileEntry {
  method: number;
  compressed: number;
  size: number;
  local: number;
  start?: number;
}

async function readCentralDirectory(path: string, limits: ZipFileLimits): Promise<FileEntry[]> {
  const handle = await open(path, "r");
  try {
    const fileSize = (await handle.stat()).size;
    const read = async (position: number, length: number): Promise<DataView> => {
      if (position < 0 || length < 0 || position + length > fileSize)
        throw new ZipRefused("not_zip");
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, position);
      if (bytesRead !== length) throw new ZipRefused("not_zip");
      return new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    };

    // The end record is in the last 22 + 65535 (comment) bytes.
    const tailLength = Math.min(fileSize, 22 + 65_535);
    if (tailLength < 22) throw new ZipRefused("not_zip");
    const tailStart = fileSize - tailLength;
    const tail = await read(tailStart, tailLength);
    let endAt = -1;
    for (let i = tailLength - 22; i >= 0; i -= 1) {
      if (tail.getUint32(i, true) === EOCD) {
        endAt = i;
        break;
      }
    }
    if (endAt < 0) throw new ZipRefused("not_zip");
    const endPos = tailStart + endAt;
    let count = tail.getUint16(endAt + 10, true);
    let cdSize = tail.getUint32(endAt + 12, true);
    let cdOffset = tail.getUint32(endAt + 16, true);
    let cdLimit = endPos;
    if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
      // ZIP64: a locator just before the end record points at the ZIP64 end record.
      const locator = await read(endPos - 20, 20);
      if (locator.getUint32(0, true) !== ZIP64_LOCATOR) throw new ZipRefused("not_zip");
      const end64Pos = safeNumber(locator.getBigUint64(8, true));
      const end64 = await read(end64Pos, 56);
      if (end64.getUint32(0, true) !== ZIP64_END) throw new ZipRefused("not_zip");
      count = safeNumber(end64.getBigUint64(32, true));
      cdSize = safeNumber(end64.getBigUint64(40, true));
      cdOffset = safeNumber(end64.getBigUint64(48, true));
      cdLimit = end64Pos;
    }
    if (count > limits.maxEntries) throw new ZipRefused("entries");
    if (cdSize > MAX_CENTRAL_DIRECTORY) throw new ZipRefused("entries");
    if (cdOffset + cdSize > cdLimit) throw new ZipRefused("not_zip");
    const cd = await read(cdOffset, cdSize);

    const floor = limits.ratioFloor ?? 0;
    const entries: FileEntry[] = [];
    let total = 0;
    let totalCompressed = 0;
    let p = 0;
    for (let n = 0; n < count; n += 1) {
      if (p + 46 > cdSize || cd.getUint32(p, true) !== CENTRAL) throw new ZipRefused("not_zip");
      const nameLength = cd.getUint16(p + 28, true);
      const extraLength = cd.getUint16(p + 30, true);
      const commentLength = cd.getUint16(p + 32, true);
      if (p + 46 + nameLength + extraLength + commentLength > cdSize)
        throw new ZipRefused("not_zip");
      const entry: FileEntry = {
        method: cd.getUint16(p + 10, true),
        compressed: cd.getUint32(p + 20, true),
        size: cd.getUint32(p + 24, true),
        local: cd.getUint32(p + 42, true),
      };
      if (
        entry.size === 0xffffffff ||
        entry.compressed === 0xffffffff ||
        entry.local === 0xffffffff
      ) {
        readZip64Extra(cd, p + 46 + nameLength, extraLength, entry);
      }
      if (entry.size > limits.maxTotalBytes) throw new ZipRefused("total_size");
      if (entry.size > floor && entry.size / Math.max(entry.compressed, 1) > limits.maxRatio)
        throw new ZipRefused("ratio");
      total += entry.size;
      totalCompressed += entry.compressed;
      if (total > limits.maxTotalBytes) throw new ZipRefused("total_size");
      entries.push(entry);
      p += 46 + nameLength + extraLength + commentLength;
    }
    if (total > floor && total / Math.max(totalCompressed, 1) > limits.maxRatio)
      throw new ZipRefused("ratio");

    // Where each entry's data starts (after its local header).
    for (const entry of entries) {
      const local = await read(entry.local, 30);
      if (local.getUint32(0, true) !== LOCAL) throw new ZipRefused("not_zip");
      entry.start = entry.local + 30 + local.getUint16(26, true) + local.getUint16(28, true);
      if (entry.start + entry.compressed > cdOffset) throw new ZipRefused("not_zip");
    }
    return entries;
  } finally {
    await handle.close();
  }
}

/** Fills the 0xFFFFFFFF fields from the ZIP64 extra field (0x0001), in their fixed order. */
function readZip64Extra(cd: DataView, at: number, length: number, entry: FileEntry): void {
  let q = at;
  while (q + 4 <= at + length) {
    const id = cd.getUint16(q, true);
    const size = cd.getUint16(q + 2, true);
    if (q + 4 + size > at + length) break;
    if (id === 0x0001) {
      let r = q + 4;
      const next = (): number => {
        if (r + 8 > q + 4 + size) throw new ZipRefused("not_zip");
        const value = safeNumber(cd.getBigUint64(r, true));
        r += 8;
        return value;
      };
      if (entry.size === 0xffffffff) entry.size = next();
      if (entry.compressed === 0xffffffff) entry.compressed = next();
      if (entry.local === 0xffffffff) entry.local = next();
      return;
    }
    q += 4 + size;
  }
  throw new ZipRefused("not_zip");
}

async function verifyEntry(path: string, entry: FileEntry): Promise<void> {
  const start = entry.start!;
  if (entry.method === 0) {
    if (entry.compressed !== entry.size) throw new ZipRefused("not_zip");
    return;
  }
  if (entry.method !== 8) throw new ZipRefused("not_zip");
  if (entry.compressed === 0) {
    if (entry.size !== 0) throw new ZipRefused("entry_size");
    return;
  }
  let inflated = 0;
  try {
    await pipeline(
      createReadStream(path, { start, end: start + entry.compressed - 1 }),
      createInflateRaw(),
      async function count(source: AsyncIterable<Buffer>) {
        for await (const chunk of source) {
          inflated += chunk.byteLength;
          if (inflated > entry.size) throw new ZipRefused("entry_size");
        }
      },
    );
  } catch (error) {
    if (error instanceof ZipRefused) throw error;
    throw new ZipRefused("entry_size");
  }
  if (inflated !== entry.size) throw new ZipRefused("entry_size");
}
