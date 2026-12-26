export interface ByteRange {
  start: number;
  end: number;
}

/**
 * The single range a player asks for ("bytes=0-1"), with an inclusive end.
 * Null: send everything, also for a header we don't read. "unsatisfiable": it
 * starts after the end.
 */
export function byteRange(
  header: string | null,
  total: number,
): ByteRange | null | "unsatisfiable" {
  const [, from, to] = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(header ?? "") ?? [];
  if (from === undefined || to === undefined || (!from && !to)) return null;
  if (!from) {
    const last = Number(to);
    return last ? { start: Math.max(0, total - last), end: total - 1 } : "unsatisfiable";
  }
  const start = Number(from);
  if (start >= total) return "unsatisfiable";
  const end = to ? Math.min(Number(to), total - 1) : total - 1;
  return end < start ? null : { start, end };
}
