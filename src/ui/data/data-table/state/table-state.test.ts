import { describe, expect, it } from "vitest";
import {
  activeFilterCount,
  defineTableState,
  parseTableState,
  serializeTableState,
  toggleSort,
  withCursor,
  withFilter,
  withQuery,
  type TableState,
} from "./table-state";

const def = defineTableState({
  sortable: ["name", "fee", "createdAt"],
  defaultSort: [{ id: "name", desc: false }],
  filters: { status: "multi", city: "single", vatExempt: "boolean", period: "dateRange" },
  pageSizes: [25, 50, 100],
  defaultPageSize: 25,
});

const p = (s: string) => new URLSearchParams(s);

describe("parseTableState", () => {
  it("returns defaults for empty params", () => {
    expect(parseTableState(p(""), def)).toEqual<TableState>({
      q: "",
      sort: [{ id: "name", desc: false }],
      filters: {},
      cursor: null,
      pageSize: 25,
      defaultSort: [{ id: "name", desc: false }],
    });
  });

  it("parses query, multi-sort, filters, cursor and page size", () => {
    const s = parseTableState(
      p(
        "q=apa&sort=-fee,name&f.status=active,idle&f.city=Bălți&f.vatExempt=1&f.period=2026-01-01..2026-02-01&cursor=abc&size=50",
      ),
      def,
    );
    expect(s).toEqual<TableState>({
      q: "apa",
      sort: [
        { id: "fee", desc: true },
        { id: "name", desc: false },
      ],
      filters: {
        status: ["active", "idle"],
        city: "Bălți",
        vatExempt: true,
        period: { from: "2026-01-01", to: "2026-02-01" },
      },
      cursor: "abc",
      pageSize: 50,
      defaultSort: [{ id: "name", desc: false }],
    });
  });

  it("drops unknown sort columns, unknown filters and bad values", () => {
    const s = parseTableState(
      p("sort=password,-fee,fee&f.secret=x&f.vatExempt=maybe&f.period=nope&size=9999&q=%20%20"),
      def,
    );
    expect(s.sort).toEqual([{ id: "fee", desc: true }]);
    expect(s.filters).toEqual({});
    expect(s.pageSize).toBe(25);
    expect(s.q).toBe("");
  });

  it("without a list of columns takes any well-formed one", () => {
    const open = defineTableState({
      defaultSort: [],
      filters: {},
      pageSizes: [25],
      defaultPageSize: 25,
    });
    expect(parseTableState(p("sort=-fee,<b>"), open).sort).toEqual([{ id: "fee", desc: true }]);
  });

  it("caps query length and number of multi values", () => {
    const long = "x".repeat(500);
    const many = Array.from({ length: 80 }, (_, i) => `v${i}`).join(",");
    const s = parseTableState(p(`q=${long}&f.status=${many}`), def);
    expect(s.q).toHaveLength(200);
    expect((s.filters.status as string[]).length).toBe(50);
  });

  it("accepts an open-ended date range and rejects reversed ones", () => {
    expect(parseTableState(p("f.period=2026-01-01.."), def).filters.period).toEqual({
      from: "2026-01-01",
      to: null,
    });
    expect(
      parseTableState(p("f.period=2026-03-01..2026-02-01"), def).filters.period,
    ).toBeUndefined();
  });

  it("uses a prefix so two tables can share a URL", () => {
    const s = parseTableState(p("a.q=one&q=two&a.sort=-name"), def, "a");
    expect(s.q).toBe("one");
    expect(s.sort).toEqual([{ id: "name", desc: true }]);
  });
});

describe("serializeTableState", () => {
  it("omits defaults and round-trips", () => {
    const state: TableState = {
      q: "apa",
      sort: [{ id: "fee", desc: true }],
      filters: { status: ["active"], vatExempt: false, period: { from: "2026-01-01", to: null } },
      cursor: "c1",
      pageSize: 100,
      defaultSort: [{ id: "name", desc: false }],
    };
    const params = serializeTableState(state, def);
    expect(params.toString()).toBe(
      "q=apa&sort=-fee&f.status=active&f.vatExempt=0&f.period=2026-01-01..&cursor=c1&size=100",
    );
    expect(parseTableState(params, def)).toEqual(state);
    expect(serializeTableState(parseTableState(p(""), def), def).toString()).toBe("");
  });

  it("keeps unrelated params and replaces only its own", () => {
    const base = p("tab=history&q=old&f.city=X");
    const out = serializeTableState(
      { ...parseTableState(p(""), def), q: "new" },
      def,
      undefined,
      base,
    );
    expect(out.get("tab")).toBe("history");
    expect(out.get("q")).toBe("new");
    expect(out.has("f.city")).toBe(false);
  });

  it("drops empty filters", () => {
    const out = serializeTableState(
      { ...parseTableState(p(""), def), filters: { status: [], city: "" } },
      def,
    );
    expect(out.toString()).toBe("");
  });
});

describe("transitions reset the cursor", () => {
  const start: TableState = { ...parseTableState(p(""), def), cursor: "c9" };

  it("withQuery trims and resets", () => {
    expect(withQuery(start, "  apa ")).toMatchObject({ q: "apa", cursor: null });
  });

  it("withFilter sets and clears", () => {
    const s1 = withFilter(start, "status", ["idle"]);
    expect(s1).toMatchObject({ filters: { status: ["idle"] }, cursor: null });
    expect(withFilter(s1, "status", undefined).filters).toEqual({});
  });

  it("withCursor only changes the cursor", () => {
    expect(withCursor(start, "c10")).toEqual({ ...start, cursor: "c10" });
  });

  it("toggleSort cycles asc, desc, off; additive keeps other columns", () => {
    const a = toggleSort(start, "fee", false);
    expect(a.sort).toEqual([{ id: "fee", desc: false }]);
    expect(a.cursor).toBeNull();
    const b = toggleSort(a, "fee", false);
    expect(b.sort).toEqual([{ id: "fee", desc: true }]);
    const c = toggleSort(b, "fee", false);
    expect(c.sort).toEqual([]);
    const d = toggleSort(a, "name", true);
    expect(d.sort).toEqual([
      { id: "fee", desc: false },
      { id: "name", desc: false },
    ]);
    const e = toggleSort(d, "fee", true);
    expect(e.sort).toEqual([
      { id: "fee", desc: true },
      { id: "name", desc: false },
    ]);
    const f = toggleSort(e, "fee", true);
    expect(f.sort).toEqual([{ id: "name", desc: false }]);
  });

  it("toggleSort ignores non-sortable columns", () => {
    expect(toggleSort(start, "secret", false, def)).toBe(start);
  });
});

describe("activeFilterCount", () => {
  it("counts filters and the search query", () => {
    expect(
      activeFilterCount({ ...parseTableState(p("q=x&f.status=a,b&f.vatExempt=0"), def) }),
    ).toBe(3);
  });
});
