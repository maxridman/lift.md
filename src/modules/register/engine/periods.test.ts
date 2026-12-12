import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  addDays,
  firstOfMonth,
  formatRange,
  isFirstOfMonth,
  parseRange,
  toInclusive,
} from "./periods";

describe("date ranges [from, to)", () => {
  it("formats an inclusive last day as an exclusive upper bound", () => {
    expect(formatRange("2026-01-01", "2026-12-31")).toBe("[2026-01-01,2027-01-01)");
    expect(formatRange("2026-02-01", null)).toBe("[2026-02-01,)");
  });

  it("parses Postgres' text form back", () => {
    expect(parseRange("[2026-01-01,2027-01-01)")).toEqual({ from: "2026-01-01", to: "2027-01-01" });
    expect(parseRange("[2026-02-01,)")).toEqual({ from: "2026-02-01", to: null });
    expect(() => parseRange("(2026-01-01,2026-02-01]")).toThrow();
    expect(toInclusive({ from: "2026-01-01", to: "2026-03-01" })).toEqual({
      from: "2026-01-01",
      until: "2026-02-28",
    });
  });

  it("adds days across months, leap years and DST changes", () => {
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-03-29", 1)).toBe("2026-03-30");
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
  });

  it("knows the first of a month", () => {
    expect(firstOfMonth("2026-07-19")).toBe("2026-07-01");
    expect(isFirstOfMonth("2026-07-01")).toBe(true);
    expect(isFirstOfMonth("2026-07-02")).toBe(false);
  });

  it("property: format then parse round-trips", () => {
    const day = fc
      .date({ min: new Date("2000-01-01"), max: new Date("2099-12-31"), noInvalidDate: true })
      .map((d) => d.toISOString().slice(0, 10));
    fc.assert(
      fc.property(day, fc.nat(4000), (from, len) => {
        const until = addDays(from, len);
        const range = parseRange(formatRange(from, until));
        expect(range).toEqual({ from, to: addDays(until, 1) });
        expect(toInclusive(range)).toEqual({ from, until });
      }),
    );
  });
});
