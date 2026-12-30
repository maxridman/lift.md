import { describe, expect, it } from "vitest";

import { shouldRemindUps, upsDueOn } from "./ups";

describe("upsDueOn", () => {
  it.each([
    ["2026-01-15", "2026-07-15"],
    ["2026-06-30", "2026-12-30"],
    ["2026-07-01", "2027-01-01"],
    ["2026-12-30", "2027-06-30"],
    ["2026-08-31", "2027-02-28"],
    ["2027-08-31", "2028-02-29"],
  ])("six months after %s is %s", (day, due) => {
    expect(upsDueOn(day)).toBe(due);
  });
});

describe("shouldRemindUps", () => {
  const due = "2027-01-10";
  it("waits for the due day, then reminds", () => {
    expect(shouldRemindUps(due, undefined, "2027-01-09")).toBe(false);
    expect(shouldRemindUps(due, undefined, "2027-01-10")).toBe(true);
  });
  it("repeats a week later, not sooner", () => {
    const last = { dueOn: due, sentOn: "2027-01-10" };
    expect(shouldRemindUps(due, last, "2027-01-16")).toBe(false);
    expect(shouldRemindUps(due, last, "2027-01-17")).toBe(true);
  });
  it("a reminder about an earlier due day does not hold back a new one", () => {
    expect(shouldRemindUps(due, { dueOn: "2026-07-10", sentOn: "2027-01-09" }, due)).toBe(true);
  });
});
