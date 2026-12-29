/*
 * Table state applied to rows already in memory. A screen that gets every row
 * searches and filters them with `filterRows` and hands them to
 * `DataTable rows`, which sorts (`sortRows`) and pages (`pageRows`) them.
 * `runQuery` does it all with a keyset cursor, for server pages that send one
 * page (clients, elevators) and the preview screens.
 */
import { decodeCursor, encodeCursor, type CursorKey, type Page } from "@/platform/pagination";
import type { FilterValue, SortItem, TableState } from "./table-state";

export interface FilterSpec<T> {
  search: (row: T) => string;
  filter?: Record<string, (row: T, value: FilterValue) => boolean>;
}

export interface QuerySpec<T> extends FilterSpec<T> {
  id: (row: T) => string;
  sort: Record<string, (row: T) => CursorKey>;
}

/** What a column sorts by. Nothing (null, undefined, "") goes last in both directions. */
export type SortValue = string | number | bigint | boolean | Date | null | undefined;

const collator = new Intl.Collator("ro", { sensitivity: "base", numeric: true });

const isEmpty = (v: SortValue) => v === null || v === undefined || v === "";

/** Compares two values in the direction asked; empty ones are last either way. */
export function compareValues(a: SortValue, b: SortValue, desc: boolean): number {
  if (isEmpty(a) || isEmpty(b)) return Number(isEmpty(a)) - Number(isEmpty(b));
  const [x, y] = [a!, b!];
  const order =
    typeof x === "string" && typeof y === "string"
      ? collator.compare(x, y)
      : x < y
        ? -1
        : x > y
          ? 1
          : 0;
  return desc ? -order : order;
}

function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase();
}

/** The rows that match the search and the filters, in the order they came. */
export function filterRows<T>(rows: readonly T[], state: TableState, spec: FilterSpec<T>): T[] {
  const q = fold(state.q);
  let out = q ? rows.filter((r) => fold(spec.search(r)).includes(q)) : [...rows];
  for (const [name, value] of Object.entries(state.filters)) {
    const fn = spec.filter?.[name];
    if (fn) out = out.filter((r) => fn(r, value));
  }
  return out;
}

/** Sorts by the columns named; equal rows, and all rows without a sort, keep their order. */
export function sortRows<T>(
  rows: readonly T[],
  sort: readonly SortItem[],
  valueOf: (columnId: string) => ((row: T) => SortValue) | undefined,
): readonly T[] {
  const by = sort.flatMap(({ id, desc }) => {
    const value = valueOf(id);
    return value ? [{ value, desc }] : [];
  });
  if (by.length === 0) return rows;
  return rows
    .map((row) => ({ row, keys: by.map((s) => s.value(row)) }))
    .sort((a, b) => {
      for (const [i, { desc }] of by.entries()) {
        const order = compareValues(a.keys[i], b.keys[i], desc);
        if (order !== 0) return order;
      }
      return 0;
    })
    .map(({ row }) => row);
}

/** One page of rows; the cursor is the number of rows before it. */
export function pageRows<T>(
  rows: readonly T[],
  state: Pick<TableState, "cursor" | "pageSize">,
): Page<T> & { first: boolean } {
  const asked = /^\d{1,9}$/.test(state.cursor ?? "") ? Number(state.cursor) : 0;
  // The list may have become shorter since the link was made.
  const start = asked < rows.length ? asked : 0;
  const end = start + state.pageSize;
  return {
    items: rows.slice(start, end),
    nextCursor: end < rows.length ? String(end) : null,
    first: start === 0,
  };
}

export function runQuery<T>(rows: readonly T[], state: TableState, spec: QuerySpec<T>): Page<T> {
  let out = filterRows(rows, state, spec);
  const sort = state.sort.filter((s) => spec.sort[s.id]);
  const keyOf = (r: T) => sort.map((s) => spec.sort[s.id]!(r));
  const cmp = (ka: CursorKey[], ida: string, kb: CursorKey[], idb: string) => {
    for (const [i, { desc }] of sort.entries()) {
      const c = compareValues(ka[i], kb[i], desc);
      if (c !== 0) return c;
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

export const inList = (value: FilterValue, v: string) => Array.isArray(value) && value.includes(v);
