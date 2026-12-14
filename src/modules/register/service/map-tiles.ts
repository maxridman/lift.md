import { type ActorContext, authorize, type PermissionCode } from "@/platform/actor";
import { NotFound, ValidationFailed } from "@/platform/problem";

import { parseByteRange } from "../engine/byte-range";
import type { MapTileStore } from "../ports";

/**
 * The self-hosted background map (ADR-071 phase 6). The browser's PMTiles
 * reader asks for byte ranges of one archive; this hands back exactly that
 * range to anyone who may see the map. Nothing is written, so nothing is
 * audited. With no file configured the route answers 404 and the maps keep
 * using OpenFreeMap (`mapStyles` decides which).
 */
const MAP = "register.map.read" satisfies PermissionCode;

export interface MapTileRange {
  bytes: Uint8Array;
  start: number;
  end: number;
  totalBytes: number;
  etag: string | null;
}

export async function readMapTiles(
  ctx: ActorContext,
  input: { range: string | null },
  deps: { mapTiles: MapTileStore | null },
): Promise<MapTileRange> {
  authorize(ctx, MAP);
  if (!deps.mapTiles) throw new NotFound();
  const range = parseByteRange(input.range);
  if (!range) throw new ValidationFailed([{ path: "range", code: "invalid_range" }]);
  const read = await deps.mapTiles.readRange(range.start, range.end);
  if (!read) throw new NotFound();
  return {
    bytes: read.bytes,
    start: range.start,
    end: range.start + read.bytes.byteLength - 1,
    totalBytes: read.totalBytes,
    etag: read.etag,
  };
}
