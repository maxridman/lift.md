import { describe, expect, it } from "vitest";

import { covers, shownStatus, spanDays, weekOf, weekStart } from "./roster";

describe("roster rules", () => {
  it("shows a planned visit from a past day as missed", () => {
    const visit = { status: "planned", team: "maintenance", endOn: "2026-12-14" } as const;
    expect(shownStatus(visit, "2026-12-15")).toBe("missed");
    expect(shownStatus(visit, "2026-12-14")).toBe("planned");
    expect(shownStatus({ ...visit, status: "visited" }, "2026-12-20")).toBe("visited");
  });

  it("never marks an installation stretch as missed", () => {
    expect(
      shownStatus({ status: "planned", team: "installation", endOn: "2026-12-01" }, "2026-12-15"),
    ).toBe("planned");
  });

  it("starts weeks on Monday", () => {
    expect(weekStart("2026-12-15")).toBe("2026-12-14"); // Tuesday
    expect(weekStart("2026-12-14")).toBe("2026-12-14"); // Monday
    expect(weekStart("2026-12-20")).toBe("2026-12-14"); // Sunday
    expect(weekOf("2026-12-28")).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
    ]);
  });

  it("counts days in a stretch and whether it covers a day", () => {
    expect(spanDays("2026-12-15", "2026-12-15")).toBe(1);
    expect(spanDays("2026-12-30", "2027-01-02")).toBe(4);
    expect(covers({ startOn: "2026-12-15", endOn: "2026-12-17" }, "2026-12-17")).toBe(true);
    expect(covers({ startOn: "2026-12-15", endOn: "2026-12-17" }, "2026-12-18")).toBe(false);
  });
});
