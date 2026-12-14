import { describe, expect, it } from "vitest";

import { MAX_TILE_RANGE_BYTES, parseByteRange } from "./byte-range";

describe("parseByteRange", () => {
  it("reads one closed range as PMTiles sends it", () => {
    expect(parseByteRange("bytes=0-16383")).toEqual({ start: 0, end: 16383 });
    expect(parseByteRange("bytes=1048576-1050000")).toEqual({ start: 1048576, end: 1050000 });
  });

  it("refuses a missing, open, multi-part or reversed range", () => {
    expect(parseByteRange(null)).toBeNull();
    expect(parseByteRange("bytes=100-")).toBeNull();
    expect(parseByteRange("bytes=-500")).toBeNull();
    expect(parseByteRange("bytes=0-10,20-30")).toBeNull();
    expect(parseByteRange("bytes=50-10")).toBeNull();
    expect(parseByteRange("items=0-10")).toBeNull();
    expect(parseByteRange("bytes=0x0-10")).toBeNull();
  });

  it("refuses a range longer than the cap", () => {
    expect(parseByteRange(`bytes=0-${MAX_TILE_RANGE_BYTES - 1}`)).not.toBeNull();
    expect(parseByteRange(`bytes=0-${MAX_TILE_RANGE_BYTES}`)).toBeNull();
  });

  it("refuses numbers past the safe integer range", () => {
    expect(parseByteRange("bytes=99999999999999999999-99999999999999999999")).toBeNull();
  });
});
