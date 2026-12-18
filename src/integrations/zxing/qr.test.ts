import QRCode from "qrcode";
import { describe, expect, it } from "vitest";

import { createZxingQrReader, imageSize } from "./qr";

describe("zxing QR reader", () => {
  const reader = createZxingQrReader();

  it("reads a sticker's link from a photo", async () => {
    const png = await QRCode.toBuffer("https://qr.lift.md/e/abcdefghijkl2345", {
      type: "png",
      width: 320,
    });
    expect(await reader.read(new Uint8Array(png))).toEqual([
      "https://qr.lift.md/e/abcdefghijkl2345",
    ]);
  });

  it("refuses pictures that are too large, and reads the size of PNG and JPEG headers", async () => {
    const png = new Uint8Array(await QRCode.toBuffer("x", { type: "png", width: 100 }));
    expect(imageSize(png)).toEqual({ width: 100, height: 100 });
    const huge = png.slice();
    new DataView(huge.buffer).setUint32(16, 30_000);
    new DataView(huge.buffer).setUint32(20, 30_000);
    expect(await reader.read(huge)).toEqual([]);
    // SOI, an APP0 segment of 4 bytes, then SOF0: precision 8, height 480, width 640.
    const jpeg = Uint8Array.from([
      0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0x01, 0xe0, 0x02, 0x80, 1,
    ]);
    expect(imageSize(jpeg)).toEqual({ width: 640, height: 480 });
    expect(imageSize(Uint8Array.from([1, 2, 3]))).toBeNull();
  });

  it("answers nothing for a photo without a code, and for bytes that are no image", async () => {
    const blank = await QRCode.toBuffer("x", { type: "png", width: 64, margin: 40 });
    // A tiny code lost in a wide margin is still fine; random bytes are not an image.
    expect(await reader.read(new Uint8Array(blank.subarray(0, 40)))).toEqual([]);
    expect(await reader.read(new Uint8Array([1, 2, 3, 4]))).toEqual([]);
  });
});
