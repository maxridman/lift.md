import { describe, expect, it } from "vitest";

import { jpegBytes, jpegSegment } from "../../../../tests/factories/jpeg";
import { isProfilePhoto, PHOTO_MAX_BYTES, PHOTO_SIDE, photoPath } from "./photo";

const bytes = (...parts: number[][]) => new Uint8Array(parts.flat());

describe("isProfilePhoto", () => {
  it("accepts a small square JPEG", () => {
    expect(isProfilePhoto(jpegBytes())).toBe(true);
    expect(isProfilePhoto(jpegBytes({ width: 64, height: 64 }))).toBe(true);
  });

  it.each([
    ["not square", jpegBytes({ width: 320, height: 200 })],
    ["too many pixels", jpegBytes({ width: PHOTO_SIDE + 1, height: PHOTO_SIDE + 1 })],
    ["no pixels", jpegBytes({ width: 0, height: 0 })],
    ["Exif (may hold the place)", jpegBytes({ extra: jpegSegment(0xe1, [1, 2]) })],
    ["IPTC", jpegBytes({ extra: jpegSegment(0xed, [1, 2]) })],
    ["a comment", jpegBytes({ extra: jpegSegment(0xfe, [1, 2]) })],
    ["too many bytes", new Uint8Array(PHOTO_MAX_BYTES + 1).fill(0xff)],
    ["a PNG", bytes([0x89, 0x50, 0x4e, 0x47])],
    ["empty", bytes()],
    ["no frame before the scan", bytes([0xff, 0xd8], jpegSegment(0xda, [0]))],
    ["cut off", bytes([0xff, 0xd8], jpegSegment(0xe0, [0]))],
    ["a broken segment", bytes([0xff, 0xd8, 0x00, 0xe0, 0, 4, 0, 0])],
    ["a zero length", bytes([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])],
    ["cut off in a segment's head", bytes([0xff, 0xd8, 0xff])],
    ["only a Huffman table", bytes([0xff, 0xd8], jpegSegment(0xc4, [0]))],
  ])("refuses %s", (_name, input) => {
    expect(isProfilePhoto(input)).toBe(false);
  });
});

it("names the photo's address with its version", () => {
  expect(photoPath("u1", "abc")).toBe("/api/v1/users/u1/photo?v=abc");
});
