import type { StatementInput } from "./types";

/** Amount fields (`...Bani`) become bigint; everything else stays as written. */
function revive(value: unknown, key = ""): unknown {
  if (typeof value === "string" && key.endsWith("Bani")) {
    if (!/^-?\d+$/.test(value)) throw new RangeError(`${key} is not whole bani`);
    return BigInt(value);
  }
  if (Array.isArray(value)) return value.map((v) => revive(v));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, revive(v, k)]));
  }
  return value;
}

/**
 * The engine input stored in a statement version's `snapshot` (canonical
 * JSON, amounts as strings), back as a `StatementInput`, so the version can
 * be recomputed (`billing:reproduce`). Approval adds the printed `document`
 * next to the input; it is not part of the input and is dropped. The engine
 * itself checks the rest (engine version, period, ranges).
 */
export function reviveStatementInput(snapshot: unknown): StatementInput {
  if (snapshot === null || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    throw new TypeError("a statement snapshot is an object");
  }
  const input = Object.fromEntries(
    Object.entries(snapshot as Record<string, unknown>).filter(([k]) => k !== "document"),
  );
  return revive(input) as StatementInput;
}
