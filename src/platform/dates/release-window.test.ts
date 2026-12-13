import { describe, expect, it } from "vitest";

import { releaseWindowProblem } from "./release-window";

/** CLAUDE.md workflow 5: no production deploy on days 1 to 3 (billing close), Chisinau time. */
describe("releaseWindowProblem", () => {
  it.each([
    ["2026-12-04T09:00:00Z", null],
    ["2026-12-31T12:00:00Z", null],
    // 31 Dec 22:30 UTC is already 1 January in Chisinau (UTC+2).
    ["2026-12-31T22:30:00Z", "billing_close"],
    ["2027-01-01T10:00:00Z", "billing_close"],
    ["2027-01-03T21:59:00Z", "billing_close"],
    // 3 Jan 22:00 UTC is 4 January in Chisinau.
    ["2027-01-03T22:00:00Z", null],
    // Summer time (UTC+3): 3 Jul 21:30 UTC is 4 July 00:30.
    ["2027-07-03T21:30:00Z", null],
    ["2027-07-03T20:30:00Z", "billing_close"],
  ])("at %s answers %s", (instant, expected) => {
    expect(releaseWindowProblem(new Date(instant), "Release 2027-01")).toBe(expected);
  });

  it("lets Max override the window by putting the token in the release title", () => {
    const closeDay = new Date("2027-01-02T10:00:00Z");
    expect(releaseWindowProblem(closeDay, "Hotfix login [billing-close-override]")).toBeNull();
    expect(releaseWindowProblem(closeDay, "Hotfix billing-close-override")).toBe("billing_close");
  });
});
