import { describe, expect, it } from "vitest";
import {
  compareValues,
  countQuery,
  filterRows,
  inList,
  pageRows,
  runQuery,
  sortRows,
  type QuerySpec,
  type SortValue,
} from "./in-memory-query";
import type { TableState } from "./table-state";

type R = { id: string; name: string; n: number; city: string };
const rows: R[] = [
  { id: "1", name: "Ștefan", n: 3, city: "a" },
  { id: "2", name: "Ana", n: 1, city: "b" },
  { id: "3", name: "Bălți", n: 3, city: "a" },
  { id: "4", name: "Costel", n: 2, city: "b" },
];
const spec: QuerySpec<R> = {
  id: (r) => r.id,
  search: (r) => r.name,
  sort: { name: (r) => r.name, n: (r) => r.n },
  filter: { city: (r, v) => inList(v, r.city) },
};
const base: TableState = {
  q: "",
  sort: [{ id: "n", desc: true }],
  filters: {},
  cursor: null,
  pageSize: 2,
};

describe("in-memory table query", () => {
  it("pages through all rows with keyset cursors in sort order", () => {
    const p1 = runQuery(rows, base, spec);
    expect(p1.items.map((r) => r.id)).toEqual(["1", "3"]);
    const p2 = runQuery(rows, { ...base, cursor: p1.nextCursor }, spec);
    expect(p2.items.map((r) => r.id)).toEqual(["4", "2"]);
    expect(p2.nextCursor).toBeNull();
  });

  it("searches without diacritics and filters", () => {
    expect(runQuery(rows, { ...base, q: "balti" }, spec).items.map((r) => r.id)).toEqual(["3"]);
    expect(countQuery(rows, { ...base, filters: { city: ["b"] } }, spec)).toBe(2);
  });
});

describe("sorting rows a screen already has", () => {
  const ids = (sort: TableState["sort"]) =>
    sortRows(rows, sort, (id) => spec.sort[id]).map((r) => r.id);

  it("keeps the rows' own order without a sort or with an unknown column", () => {
    expect(ids([])).toEqual(["1", "2", "3", "4"]);
    expect(ids([{ id: "gone", desc: false }])).toEqual(["1", "2", "3", "4"]);
  });

  it("sorts by several columns; equal rows keep their order", () => {
    expect(ids([{ id: "n", desc: true }])).toEqual(["1", "3", "4", "2"]);
    expect(
      ids([
        { id: "n", desc: true },
        { id: "name", desc: false },
      ]),
    ).toEqual(["3", "1", "4", "2"]);
  });

  it("puts empty values last in both directions, and numbers in text by size", () => {
    const order = (values: SortValue[], desc: boolean) =>
      [...values].sort((a, b) => compareValues(a, b, desc));
    expect(order([null, 2n, "", 10n, undefined], false).slice(0, 2)).toEqual([2n, 10n]);
    expect(order([null, 2n, "", 10n, undefined], true).slice(0, 2)).toEqual([10n, 2n]);
    expect(order(["Nr. 10", "Nr. 9"], false)).toEqual(["Nr. 9", "Nr. 10"]);
  });

  it("pages by the number of rows before, and starts again past the end", () => {
    const first = pageRows(rows, { cursor: null, pageSize: 3 });
    expect(first).toMatchObject({ nextCursor: "3", first: true });
    const second = pageRows(rows, { cursor: "3", pageSize: 3 });
    expect(second.items.map((r) => r.id)).toEqual(["4"]);
    expect(second).toMatchObject({ nextCursor: null, first: false });
    expect(pageRows(rows, { cursor: "40", pageSize: 3 }).first).toBe(true);
    expect(pageRows(rows, { cursor: "a keyset cursor", pageSize: 3 }).first).toBe(true);
  });

  it("filters without changing the order", () => {
    const found = filterRows(rows, { ...base, filters: { city: ["a"] } }, spec);
    expect(found.map((r) => r.id)).toEqual(["1", "3"]);
  });
});
