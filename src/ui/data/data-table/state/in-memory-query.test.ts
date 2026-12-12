import { describe, expect, it } from "vitest";
import { countQuery, inList, runQuery, type QuerySpec } from "./in-memory-query";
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
