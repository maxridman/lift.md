import { describe, expect, it } from "vitest";

import { dumpsToDelete } from "./retention";

/** Phase 5 plan scope 5: off-site dumps keep 30 daily and 12 monthly. */
describe("dumpsToDelete", () => {
  const days = (from: string, count: number): string[] => {
    const start = new Date(`${from}T00:00:00Z`).getTime();
    return Array.from({ length: count }, (_, i) =>
      new Date(start + i * 86_400_000).toISOString().slice(0, 10),
    );
  };

  it("keeps everything while there are 30 days or fewer", () => {
    expect(dumpsToDelete(days("2026-12-01", 30))).toEqual([]);
  });

  it("keeps the newest 30 days and the first dump of each of the last 12 months", () => {
    const all = days("2025-10-01", 440); // to 2026-12-14
    const deleted = new Set(dumpsToDelete(all));
    const kept = all.filter((d) => !deleted.has(d));
    // The newest 30 days.
    expect(kept.slice(-30)).toEqual(all.slice(-30));
    // Monthly: the first of each month for the 12 months before them, oldest dropped.
    const monthly = kept.slice(0, -30);
    expect(monthly).toEqual([
      "2025-12-01",
      "2026-01-01",
      "2026-02-01",
      "2026-03-01",
      "2026-04-01",
      "2026-05-01",
      "2026-06-01",
      "2026-07-01",
      "2026-08-01",
      "2026-09-01",
      "2026-10-01",
      "2026-11-01",
    ]);
  });

  it("takes a month's earliest dump when the 1st is missing, and ignores duplicates", () => {
    const all = ["2026-01-03", "2026-01-09", ...days("2026-02-01", 30), "2026-02-01"];
    expect(dumpsToDelete(all)).toEqual(["2026-01-09"]);
  });
});
