import { describe, expect, it } from "vitest";

import { checkPmtiles } from "./map-tiles";

function archive(version: number, size = 200): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set(Buffer.from("PMTiles", "latin1"), 0);
  bytes[7] = version;
  return bytes;
}

describe("checkPmtiles", () => {
  it("accepts a PMTiles v3 archive", () => {
    expect(checkPmtiles(archive(3))).toBeNull();
  });

  it("refuses another file, an old version or a tiny file", () => {
    expect(checkPmtiles(new Uint8Array(200))).toMatch(/not a PMTiles/);
    expect(checkPmtiles(archive(2))).toMatch(/version 2/);
    expect(checkPmtiles(archive(3, 50))).toMatch(/too small/);
  });
});
