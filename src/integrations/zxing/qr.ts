import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";

/** At most this many codes per photo (a sticker has one; more is noise). */
const MAX_CODES = 4;
/** Larger pictures are not read (Telegram photos are at most 2560 px a side). */
const MAX_SIDE_PX = 4096;
const MAX_PIXELS = 16_000_000;

/**
 * Width and height from a PNG or JPEG header, or null for any other format
 * (or a header that doesn't parse): only those two are read.
 */
export function imageSize(b: Uint8Array): { width: number; height: number } | null {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let at = 2;
  while (at + 9 < b.length) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1]!;
    // Start of frame (baseline, progressive and the rest; not DHT 0xc4, JPG 0xc8, DAC 0xcc).
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: view.getUint16(at + 5), width: view.getUint16(at + 7) };
    }
    at += 2 + view.getUint16(at + 2);
  }
  return null;
}

let ready: Promise<unknown> | undefined;

/**
 * Loads the decoder's WebAssembly from the installed package, never from a
 * CDN (zxing-wasm's browser default): the worker makes no call for it.
 */
function prepare(): Promise<unknown> {
  ready ??= (async () => {
    const path = createRequire(import.meta.url).resolve("zxing-wasm/reader/zxing_reader.wasm");
    const bytes = await readFile(path);
    const wasmBinary = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    return prepareZXingModule({ overrides: { wasmBinary }, fireImmediately: true });
  })();
  return ready;
}

/**
 * The QR codes in a photo (bot v2, ADR-091: a technician photographs the
 * lift's QR sticker). Only PNG and JPEG up to 4096 px a side and 16 MP are
 * read; zxing-wasm decodes them inside WebAssembly, so the bytes never reach
 * native code.
 */
export function createZxingQrReader(): { read(image: Uint8Array): Promise<string[]> } {
  return {
    async read(image: Uint8Array): Promise<string[]> {
      // The photo is not scanned yet: refuse what could make the decoder allocate a lot.
      const size = imageSize(image);
      if (!size || size.width > MAX_SIDE_PX || size.height > MAX_SIDE_PX) return [];
      if (size.width * size.height > MAX_PIXELS) return [];
      await prepare();
      try {
        const results = await readBarcodes(new Blob([image as Uint8Array<ArrayBuffer>]), {
          formats: ["QRCode"],
          tryHarder: true,
          maxNumberOfSymbols: MAX_CODES,
        });
        return results.filter((r) => r.isValid && r.text).map((r) => r.text);
      } catch (error) {
        // A decoder that aborted is loaded again for the next photo.
        ready = undefined;
        throw error;
      }
    },
  };
}
