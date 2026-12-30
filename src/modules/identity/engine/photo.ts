/**
 * What a stored profile photo may be (ADR-118). The browser crops the chosen
 * picture to a square and redraws it as a small JPEG, which drops the phone's
 * metadata (place, time, device). The server doesn't trust that: it rebuilds the
 * JPEG from the segments it knows and refuses anything else. Pure.
 */
export const PHOTO_MAX_BYTES = 150_000;
export const PHOTO_SIDE = 320;

const byte = (bytes: Uint8Array, at: number) => bytes[at] ?? -1;
const word = (bytes: Uint8Array, at: number) => byte(bytes, at) * 256 + byte(bytes, at + 1);

/** Baseline, extended and progressive frames: what browsers write. */
const FRAMES = [0xc0, 0xc1, 0xc2];
/** JFIF, colour profile, Adobe colour, then tables, restart interval and frames. */
const KEPT = [0xe0, 0xe2, 0xee, 0xdb, 0xc4, 0xdd, ...FRAMES];
const COMMENT = 0xfe;
const START_OF_SCAN = 0xda;
const END_OF_IMAGE = 0xd9;

/** Exif, XMP, IPTC and comments; Safari adds an empty Exif even to a redrawn picture. */
const isDropped = (marker: number) => (marker >= 0xe1 && marker <= 0xef) || marker === COMMENT;
/** Inside a scan, FF 00 is data and FF D0 to D7 are restarts; any other marker ends it. */
const staysInScan = (marker: number) => marker === 0 || (marker >= 0xd0 && marker <= 0xd7);

function endOfScan(bytes: Uint8Array, from: number): number {
  let at = from;
  while (at < bytes.byteLength && (byte(bytes, at) !== 0xff || staysInScan(byte(bytes, at + 1)))) {
    at += 1;
  }
  return at;
}

function isSmallSquare(bytes: Uint8Array, at: number): boolean {
  const height = word(bytes, at + 5);
  return height > 0 && height <= PHOTO_SIDE && word(bytes, at + 7) === height;
}

/**
 * The photo to store: a square JPEG of at most PHOTO_SIDE pixels, rebuilt from
 * the parts a picture needs, so metadata and anything after its end are left
 * out. Null for everything else. Markers outside the list are refused, not
 * skipped: a decoder could read them differently and see another picture.
 */
export function cleanPhoto(bytes: Uint8Array): Uint8Array | null {
  if (bytes.byteLength > PHOTO_MAX_BYTES || word(bytes, 0) !== 0xffd8) return null;
  const parts = [bytes.subarray(0, 2)];
  let frames = 0;
  let scans = 0;
  let at = 2;
  while (byte(bytes, at) === 0xff) {
    const marker = byte(bytes, at + 1);
    if (marker === END_OF_IMAGE) {
      return scans > 0 ? join([...parts, bytes.subarray(at, at + 2)]) : null;
    }
    const length = word(bytes, at + 2);
    let end = at + 2 + length;
    if (length < 2 || end > bytes.byteLength) return null;
    if (FRAMES.includes(marker)) {
      frames += 1;
      if (frames > 1 || !isSmallSquare(bytes, at)) return null;
    }
    if (marker === START_OF_SCAN) {
      if (frames === 0) return null;
      scans += 1;
      end = endOfScan(bytes, end);
      parts.push(bytes.subarray(at, end));
    } else if (KEPT.includes(marker)) {
      parts.push(bytes.subarray(at, end));
    } else if (!isDropped(marker)) {
      return null;
    }
    at = end;
  }
  return null;
}

function join(parts: Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.byteLength;
  }
  return all;
}

/** The photo's address. The version changes with the picture, so browsers may keep each one. */
export const photoPath = (userId: string, version: string) =>
  `/api/v1/users/${userId}/photo?v=${version}`;
