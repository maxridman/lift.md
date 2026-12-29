/*
 * DataTable state <-> URL search params. Pure and framework-free so it is
 * easy to test and can be shared by server pages (to fetch) and the client
 * (to update the URL). Everything from the URL is untrusted: unknown columns,
 * unknown filters and malformed values are dropped, sizes are capped.
 */

export type SortItem = { id: string; desc: boolean };
export type DateRangeValue = { from: string; to: string | null };
export type FilterValue = string | string[] | boolean | DateRangeValue;
export type FilterKind = "single" | "multi" | "boolean" | "dateRange";

export interface TableState {
  q: string;
  sort: SortItem[];
  filters: Record<string, FilterValue>;
  cursor: string | null;
  pageSize: number;
  /** The table's own order, for "Default" in the Views menu; never written to the URL. */
  defaultSort?: readonly SortItem[];
}

export interface TableStateDef {
  /**
   * Columns the server can sort by. Left out where the screen gets every row
   * (`DataTable rows`): each column there says how it sorts, and the table
   * ignores a column it doesn't have.
   */
  sortable?: readonly string[];
  defaultSort: readonly SortItem[];
  filters: Readonly<Record<string, FilterKind>>;
  pageSizes: readonly number[];
  defaultPageSize: number;
}

export const MAX_QUERY_LENGTH = 200;
export const MAX_MULTI_VALUES = 50;
export const MAX_VALUE_LENGTH = 100;
export const MAX_SORT_COLUMNS = 3;
/** The shape of a column id, for tables that check the id themselves. */
const COLUMN_ID = /^[a-z][\w.-]{0,63}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function defineTableState(def: TableStateDef): TableStateDef {
  return def;
}

function key(prefix: string | undefined, name: string): string {
  return prefix ? `${prefix}.${name}` : name;
}

function canSort(def: TableStateDef, id: string): boolean {
  return def.sortable ? def.sortable.includes(id) : COLUMN_ID.test(id);
}

function parseSort(raw: string | null, def: TableStateDef): SortItem[] {
  if (raw === null) return def.defaultSort.map((s) => ({ ...s }));
  const seen = new Set<string>();
  const out: SortItem[] = [];
  for (const part of raw.split(",")) {
    const desc = part.startsWith("-");
    const id = desc ? part.slice(1) : part;
    if (!canSort(def, id) || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, desc });
    if (out.length === MAX_SORT_COLUMNS) break;
  }
  return out;
}

function parseFilter(kind: FilterKind, raw: string): FilterValue | undefined {
  switch (kind) {
    case "single": {
      const v = raw.trim().slice(0, MAX_VALUE_LENGTH);
      return v === "" ? undefined : v;
    }
    case "multi": {
      const values = [
        ...new Set(
          raw
            .split(",")
            .map((v) => v.trim().slice(0, MAX_VALUE_LENGTH))
            .filter(Boolean),
        ),
      ].slice(0, MAX_MULTI_VALUES);
      return values.length ? values : undefined;
    }
    case "boolean":
      return raw === "1" ? true : raw === "0" ? false : undefined;
    case "dateRange": {
      const [from, to = "", ...rest] = raw.split("..");
      if (rest.length || !from || !ISO_DATE.test(from)) return undefined;
      if (to === "") return { from, to: null };
      if (!ISO_DATE.test(to) || to <= from) return undefined;
      return { from, to };
    }
  }
}

export function parseTableState(
  params: URLSearchParams,
  def: TableStateDef,
  prefix?: string,
): TableState {
  const filters: Record<string, FilterValue> = {};
  for (const [name, kind] of Object.entries(def.filters)) {
    const raw = params.get(key(prefix, `f.${name}`));
    if (raw === null) continue;
    const value = parseFilter(kind, raw);
    if (value !== undefined) filters[name] = value;
  }
  const size = Number(params.get(key(prefix, "size")));
  const cursor = params.get(key(prefix, "cursor"));
  return {
    q: (params.get(key(prefix, "q")) ?? "").trim().slice(0, MAX_QUERY_LENGTH),
    sort: parseSort(params.get(key(prefix, "sort")), def),
    filters,
    cursor: cursor && cursor.length <= 512 ? cursor : null,
    pageSize: def.pageSizes.includes(size) ? size : def.defaultPageSize,
    defaultSort: def.defaultSort,
  };
}

function encodeFilter(value: FilterValue): string | null {
  if (typeof value === "boolean") return value ? "1" : "0";
  if (typeof value === "string") return value === "" ? null : value;
  if (Array.isArray(value)) return value.length ? value.join(",") : null;
  return `${value.from}..${value.to ?? ""}`;
}

function sortEquals(a: readonly SortItem[], b: readonly SortItem[]): boolean {
  return a.length === b.length && a.every((s, i) => s.id === b[i]?.id && s.desc === b[i]?.desc);
}

/** Writes the state into a copy of `base`, removing this table's old keys first. */
export function serializeTableState(
  state: TableState,
  def: TableStateDef,
  prefix?: string,
  base?: URLSearchParams,
): URLSearchParams {
  const out = new URLSearchParams(base);
  const own = (k: string) =>
    prefix ? k.startsWith(`${prefix}.`) : !k.includes(".") || k.startsWith("f.");
  const ownKeys = new Set(["q", "sort", "cursor", "size"].map((k) => key(prefix, k)));
  for (const k of [...out.keys()]) {
    if (ownKeys.has(k) || (own(k) && k.startsWith(key(prefix, "f.")))) out.delete(k);
  }
  if (state.q) out.set(key(prefix, "q"), state.q);
  if (!sortEquals(state.sort, def.defaultSort)) {
    out.set(key(prefix, "sort"), state.sort.map((s) => (s.desc ? `-${s.id}` : s.id)).join(","));
  }
  for (const name of Object.keys(def.filters)) {
    const value = state.filters[name];
    if (value === undefined) continue;
    const encoded = encodeFilter(value);
    if (encoded !== null) out.set(key(prefix, `f.${name}`), encoded);
  }
  if (state.cursor) out.set(key(prefix, "cursor"), state.cursor);
  if (state.pageSize !== def.defaultPageSize) out.set(key(prefix, "size"), String(state.pageSize));
  return out;
}

export function withQuery(state: TableState, q: string): TableState {
  return { ...state, q: q.trim().slice(0, MAX_QUERY_LENGTH), cursor: null };
}

export function withFilter(
  state: TableState,
  name: string,
  value: FilterValue | undefined,
): TableState {
  const filters = { ...state.filters };
  if (value === undefined || (Array.isArray(value) && value.length === 0) || value === "")
    delete filters[name];
  else filters[name] = value;
  return { ...state, filters, cursor: null };
}

export function withCursor(state: TableState, cursor: string | null): TableState {
  return { ...state, cursor };
}

export function withPageSize(state: TableState, pageSize: number): TableState {
  return { ...state, pageSize, cursor: null };
}

export function resetFilters(state: TableState): TableState {
  return { ...state, q: "", filters: {}, cursor: null };
}

/**
 * Click on a header: asc, then desc, then off. `additive` (Shift+click)
 * keeps other sorted columns; otherwise this column becomes the only one.
 */
export function toggleSort(
  state: TableState,
  id: string,
  additive: boolean,
  def?: TableStateDef,
): TableState {
  if (def && !canSort(def, id)) return state;
  const current = state.sort.find((s) => s.id === id);
  const next: SortItem | null = !current
    ? { id, desc: false }
    : !current.desc
      ? { id, desc: true }
      : null;
  let sort: SortItem[];
  if (additive) {
    sort = current
      ? state.sort.flatMap((s) => (s.id === id ? (next ? [next] : []) : [s]))
      : [...state.sort, next!].slice(0, MAX_SORT_COLUMNS);
  } else {
    sort = next ? [next] : [];
  }
  return { ...state, sort, cursor: null };
}

export function activeFilterCount(state: TableState): number {
  return Object.keys(state.filters).length + (state.q ? 1 : 0);
}
