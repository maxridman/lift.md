import { describe, expect, it } from "vitest";

import { jpegBytes, jpegSegment } from "../../../../tests/factories/jpeg";
import { cleanPhoto, PHOTO_MAX_BYTES, PHOTO_SIDE, photoPath } from "./photo";

const bytes = (...parts: number[][]) => new Uint8Array(parts.flat());
const START = [0xff, 0xd8];
const END = [0xff, 0xd9];
const frame = (side: number) =>
  jpegSegment(0xc0, [8, side >> 8, side & 255, side >> 8, side & 255]);
const scan = jpegSegment(0xda, [0]);

describe("cleanPhoto", () => {
  it("keeps a small square JPEG as it is", () => {
    for (const side of [64, PHOTO_SIDE]) {
      const jpeg = jpegBytes({ width: side, height: side });
      expect(cleanPhoto(jpeg)).toEqual(jpeg);
    }
  });

  it.each([
    ["Exif (may hold the place; Safari always adds one)", 0xe1],
    ["IPTC", 0xed],
    ["a comment", 0xfe],
  ])("leaves out %s", (_name, marker) => {
    const jpeg = jpegBytes({ extra: jpegSegment(marker, [1, 2]) });
    expect(cleanPhoto(jpeg)).toEqual(jpegBytes());
  });

  it("leaves out what follows the end of the picture", () => {
    expect(cleanPhoto(bytes([...jpegBytes()], [1, 2, 3]))).toEqual(jpegBytes());
  });

  it("reads escaped bytes, restarts and several scans, as in a progressive JPEG", () => {
    const data = [1, 0xff, 0x00, 2, 0xff, 0xd0, 3];
    const jpeg = bytes(START, frame(64), scan, data, jpegSegment(0xc4, [0]), scan, data, END);
    expect(cleanPhoto(jpeg)).toEqual(jpeg);
  });

  it.each([
    ["not square", jpegBytes({ width: 320, height: 200 })],
    ["too many pixels", jpegBytes({ width: PHOTO_SIDE + 1, height: PHOTO_SIDE + 1 })],
    ["no pixels", jpegBytes({ width: 0, height: 0 })],
    ["too many bytes", new Uint8Array(PHOTO_MAX_BYTES + 1).fill(0xff)],
    ["a PNG", bytes([0x89, 0x50, 0x4e, 0x47])],
    ["empty", bytes()],
    ["no frame before the scan", bytes(START, scan, END)],
    ["no scan", bytes(START, frame(64), END)],
    ["no end", bytes(START, frame(64), scan, [1, 2])],
    ["a second frame", bytes(START, frame(64), frame(64), scan, END)],
    // A decoder reads D0 without a length, so the two would see different pictures.
    ["a marker without a length", bytes(START, [0xff, 0xd0, 0, 4, 0, 0], frame(64), scan, END)],
    ["fill bytes", bytes(START, [0xff, 0xff, 0, 4, 0, 0], frame(64), scan, END)],
    ["a segment past the end", bytes(START, [0xff, 0xe0, 0, 9, 0])],
    ["a zero length", bytes(START, [0xff, 0xe0, 0, 0, 0, 0])],
    ["cut off in a segment's head", bytes(START, [0xff])],
  ])("refuses %s", (_name, input) => {
    expect(cleanPhoto(input)).toBeNull();
  });
});

it("names the photo's address with its version", () => {
  expect(photoPath("u1", "abc")).toBe("/api/v1/users/u1/photo?v=abc");
});
