/**
 * What a stored profile photo may be (ADR-118). The browser crops the chosen
 * picture to a square and redraws it as a small JPEG, which drops the phone's
 * metadata (place, time, device). The server doesn't trust that: it reads the
 * JPEG's own segments and refuses anything else. Pure.
 */
export const PHOTO_MAX_BYTES = 150_000;
export const PHOTO_SIDE = 320;

const byte = (bytes: Uint8Array, at: number) => bytes[at] ?? -1;
const word = (bytes: Uint8Array, at: number) => byte(bytes, at) * 256 + byte(bytes, at + 1);

/** Frame headers: C0 to CF, except DHT (C4), JPG (C8) and DAC (CC). */
const isFrame = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
/** APP1 (Exif, XMP), APP13 (IPTC) and comments can say where a picture was taken. */
const isMetadata = (marker: number) => [0xe1, 0xed, 0xfe].includes(marker);
const START_OF_SCAN = 0xda;

/** A square JPEG of at most PHOTO_SIDE pixels and PHOTO_MAX_BYTES, without metadata. */
export function isProfilePhoto(bytes: Uint8Array): boolean {
  if (bytes.byteLength > PHOTO_MAX_BYTES || word(bytes, 0) !== 0xffd8) return false;
  let square = false;
  let at = 2;
  while (at < bytes.byteLength) {
    const marker = byte(bytes, at + 1);
    const length = word(bytes, at + 2);
    if (byte(bytes, at) !== 0xff || length < 2 || isMetadata(marker)) return false;
    if (marker === START_OF_SCAN) return square;
    if (isFrame(marker)) {
      const height = word(bytes, at + 5);
      square = height > 0 && height <= PHOTO_SIDE && word(bytes, at + 7) === height;
    }
    at += 2 + length;
  }
  return false;
}

/** The photo's address. The version changes with the picture, so browsers may keep each one. */
export const photoPath = (userId: string, version: string) =>
  `/api/v1/users/${userId}/photo?v=${version}`;
