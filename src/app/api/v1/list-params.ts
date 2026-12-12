/**
 * The common list parameters from a query string; the services validate them
 * (Zod), so a malformed value becomes a 422, never a crash.
 */
export function listParams(p: Record<string, string>) {
  return {
    q: p.q,
    cursor: p.cursor ?? null,
    // NaN (e.g. "abc") fails the services' Zod check with a 422.
    limit: p.limit === undefined || p.limit === "" ? undefined : Number(p.limit),
  };
}
