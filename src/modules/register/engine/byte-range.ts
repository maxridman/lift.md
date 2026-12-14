/**
 * The one form of HTTP Range the map tiles route serves (ADR-071): a single
 * closed range `bytes=start-end`, which is what the PMTiles reader sends.
 * Pure, so it is unit-tested without a server.
 */

/** Longest range served at once: a PMTiles directory or a dense tile is far smaller. */
export const MAX_TILE_RANGE_BYTES = 4 * 1024 * 1024;

export interface ByteRange {
  readonly start: number;
  /** Inclusive, as in the header. */
  readonly end: number;
}

const RANGE = /^bytes=(\d{1,15})-(\d{1,15})$/;

/** The range asked for, or null when it is missing, malformed or too long. */
export function parseByteRange(header: string | null): ByteRange | null {
  const match = header ? RANGE.exec(header.trim()) : null;
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  if (end < start || end - start + 1 > MAX_TILE_RANGE_BYTES) return null;
  return { start, end };
}
