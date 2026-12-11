/**
 * Values that survive a jsonb round trip unchanged. Money (bigint) and dates
 * must be converted at the edge first (platform/money, platform/dates), so a
 * stored idempotent response or event payload replays exactly as written.
 */
export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue | undefined };

export type JsonObject = { [key: string]: JsonValue | undefined };
