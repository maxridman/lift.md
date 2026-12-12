import { inflateRawSync } from "node:zlib";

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
