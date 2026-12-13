import { createHash } from "node:crypto";

/**
 * Canonical JSON for the inputs hash: object keys sorted, bigints as
 * decimal strings, and every array sorted by its items' canonical form, so
 * the order the service loaded rows in never matters.
 * Shared by the pure engines (billing, payroll); `node:crypto` is its only
 * import: hashing is computation, not I/O.
 */
function normalise(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) {
    // Every input array is a set of rows: sort by each row's own canonical
    // form, so neither load order nor duplicate ids can change the hash.
    return value
      .map(normalise)
      .map((item) => ({ item, key: JSON.stringify(item) }))
      .sort((a, b) => compare(a.key, b.key))
      .map(({ item }) => item);
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort(compare)
        .map((k) => [k, normalise((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
}

/** Code-unit order: the same in every locale and runtime. */
export function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(normalise(value));
}

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}
