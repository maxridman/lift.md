import { describe, expect, it } from "vitest";

import { systemActor } from "@/platform/actor";
import { Forbidden, NotFound, ValidationFailed } from "@/platform/problem";

import type { MapTileStore } from "../ports";
import { readMapTiles } from "./map-tiles";

const FILE = Uint8Array.from({ length: 100 }, (_, i) => i);

const store: MapTileStore = {
  async readRange(start, end) {
    if (start >= FILE.length) return null;
    return { bytes: FILE.slice(start, end + 1), totalBytes: FILE.length, etag: '"abc"' };
  },
};

const viewer = systemActor("worker:test", ["register.map.read"], { requestId: "r1" });
const stranger = systemActor("worker:test", [], { requestId: "r2" });

describe("readMapTiles", () => {
  it("returns the asked range with the file's size", async () => {
    const out = await readMapTiles(viewer, { range: "bytes=10-19" }, { mapTiles: store });
    expect([...out.bytes]).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
    expect(out).toMatchObject({ start: 10, end: 19, totalBytes: 100, etag: '"abc"' });
  });

  it("reports the real end when the range runs past the file", async () => {
    const out = await readMapTiles(viewer, { range: "bytes=90-16383" }, { mapTiles: store });
    expect(out).toMatchObject({ start: 90, end: 99, totalBytes: 100 });
  });

  it("checks the map permission before anything else", async () => {
    await expect(
      readMapTiles(stranger, { range: null }, { mapTiles: null }),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  it("answers 404 when no file is configured or the range is past its end", async () => {
    await expect(
      readMapTiles(viewer, { range: "bytes=0-9" }, { mapTiles: null }),
    ).rejects.toBeInstanceOf(NotFound);
    await expect(
      readMapTiles(viewer, { range: "bytes=200-300" }, { mapTiles: store }),
    ).rejects.toBeInstanceOf(NotFound);
  });

  it("refuses a missing or malformed range", async () => {
    await expect(readMapTiles(viewer, { range: null }, { mapTiles: store })).rejects.toBeInstanceOf(
      ValidationFailed,
    );
    await expect(
      readMapTiles(viewer, { range: "bytes=5-" }, { mapTiles: store }),
    ).rejects.toBeInstanceOf(ValidationFailed);
  });
});
