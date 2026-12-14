import { describe, expect, it } from "vitest";

import { fillActivity, periodStart, periodStarts } from "./activity";

describe("problems chart periods", () => {
  it("starts weeks on Monday, quarters and years on their first day", () => {
    // 2026-12-14 is a Monday; 2026-12-20 a Sunday.
    expect(periodStart("week", "2026-12-14")).toBe("2026-12-14");
    expect(periodStart("week", "2026-12-20")).toBe("2026-12-14");
    expect(periodStart("month", "2026-12-14")).toBe("2026-12-01");
    expect(periodStart("quarter", "2026-12-14")).toBe("2026-10-01");
    expect(periodStart("quarter", "2026-01-31")).toBe("2026-01-01");
    expect(periodStart("year", "2026-12-14")).toBe("2026-01-01");
  });

  it("ends every span with the current period", () => {
    const days = periodStarts("day", "2026-12-14");
    expect(days).toHaveLength(30);
    expect(days.at(0)).toBe("2026-11-15");
    expect(days.at(-1)).toBe("2026-12-14");
    expect(periodStarts("month", "2026-02-10").slice(0, 2)).toEqual(["2025-03-01", "2025-04-01"]);
    expect(periodStarts("quarter", "2026-12-14").at(0)).toBe("2025-01-01");
    expect(periodStarts("year", "2026-12-14")).toEqual([
      "2022-01-01",
      "2023-01-01",
      "2024-01-01",
      "2025-01-01",
      "2026-01-01",
    ]);
    expect(periodStarts("week", "2026-12-16").at(-2)).toBe("2026-12-07");
  });

  it("fills quiet periods with zero and keeps the counted ones", () => {
    const points = fillActivity("day", "2026-12-14", [
      { bucket: "2026-12-13", reports: 4, stops: 1 },
      { bucket: "2026-12-14", reports: 2, stops: 2 },
    ]);
    expect(points.at(-1)).toEqual({ start: "2026-12-14", reports: 2, stops: 2 });
    expect(points.at(-2)).toEqual({ start: "2026-12-13", reports: 4, stops: 1 });
    expect(points.at(-3)).toEqual({ start: "2026-12-12", reports: 0, stops: 0 });
  });
});
