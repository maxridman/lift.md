/*
 * In-memory data source for preview screens: real keyset paging, multi-sort,
 * search and filters over the fixtures, with an optional delay and simulated
 * error (`?simulate=error` / `?simulate=slow` on the page URL).
 */
import { decodeCursor, encodeCursor, type CursorKey, type Page } from "@/platform/pagination";
import type { FilterValue, TableState } from "@/ui";
import { previewMarker } from "./marker";

export { previewMarker };

export interface QuerySpec<T> {
  id: (row: T) => string;
  search: (row: T) => string;
  sort: Record<string, (row: T) => CursorKey>;
  filter?: Record<string, (row: T, value: FilterValue) => boolean>;
}

const collator = new Intl.Collator("ro", { sensitivity: "base", numeric: true });

function compareKeys(a: CursorKey, b: CursorKey): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (typeof a === "string" && typeof b === "string") return collator.compare(a, b);
  return a < b ? -1 : 1;
}

function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase();
}

export function runQuery<T>(rows: readonly T[], state: TableState, spec: QuerySpec<T>): Page<T> {
  const q = fold(state.q);
  let out = q ? rows.filter((r) => fold(spec.search(r)).includes(q)) : [...rows];
  for (const [name, value] of Object.entries(state.filters)) {
    const fn = spec.filter?.[name];
    if (fn) out = out.filter((r) => fn(r, value));
  }
  const sort = state.sort.filter((s) => spec.sort[s.id]);
  const keyOf = (r: T) => sort.map((s) => spec.sort[s.id]!(r));
  const cmp = (ka: CursorKey[], ida: string, kb: CursorKey[], idb: string) => {
    for (let i = 0; i < sort.length; i += 1) {
      const c = compareKeys(ka[i] ?? null, kb[i] ?? null);
      if (c !== 0) return sort[i]!.desc ? -c : c;
    }
    return ida < idb ? -1 : ida > idb ? 1 : 0;
  };
  out.sort((a, b) => cmp(keyOf(a), spec.id(a), keyOf(b), spec.id(b)));
  const cursor = decodeCursor(state.cursor);
  if (cursor) out = out.filter((r) => cmp(keyOf(r), spec.id(r), cursor.k, cursor.id) > 0);
  const items = out.slice(0, state.pageSize);
  const last = items.at(-1);
  const nextCursor =
    out.length > state.pageSize && last
      ? encodeCursor({ k: keyOf(last), id: spec.id(last) })
      : null;
  return { items, nextCursor };
}

export function countQuery<T>(rows: readonly T[], state: TableState, spec: QuerySpec<T>): number {
  return runQuery(rows, { ...state, cursor: null, pageSize: Number.MAX_SAFE_INTEGER }, spec).items
    .length;
}

export function simulateMode(search: string): "error" | "slow" | "empty" | null {
  const m = new URLSearchParams(search).get("simulate");
  return m === "error" || m === "slow" || m === "empty" ? m : null;
}

export const inList = (value: FilterValue, v: string) => Array.isArray(value) && value.includes(v);
