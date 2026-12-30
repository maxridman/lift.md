import { describe, expect, it } from "vitest";

import {
  comparePressing,
  compareTasks,
  isOverdue,
  MAX_TITLE,
  nextReminderAt,
  titleFrom,
} from "./tasks";

describe("titleFrom", () => {
  it("folds spaces and keeps a short text as it is", () => {
    expect(titleFrom("  schimbați\n contactorul  ", "Task")).toBe("schimbați contactorul");
  });

  it("uses the fallback for empty text", () => {
    expect(titleFrom("   ", "Photo from Mentenanță")).toBe("Photo from Mentenanță");
  });

  it("cuts a long text at a word, within the limit", () => {
    const long = Array.from({ length: 80 }, (_, i) => `word${i}`).join(" ");
    const title = titleFrom(long, "Task");
    expect(title.length).toBeLessThanOrEqual(MAX_TITLE);
    expect(title.endsWith("…")).toBe(true);
    // The cut falls between words: the last word before "…" is whole.
    expect(title).toMatch(/ word\d+…$/);
    expect(long).toContain(title.slice(0, -1));
  });
});

describe("compareTasks", () => {
  const base = { open: true, priority: "standard" as const, dueOn: null, createdAt: "2026-12-10" };
  it("puts open work first, then Urgent, Important, Standard", () => {
    const rows = [
      { ...base, open: false, priority: "urgent" as const },
      base,
      { ...base, priority: "important" as const },
      { ...base, priority: "urgent" as const },
    ];
    expect([...rows].sort(compareTasks).map((r) => `${r.open}:${r.priority}`)).toEqual([
      "true:urgent",
      "true:important",
      "true:standard",
      "false:urgent",
    ]);
  });
  it("then the nearest due day, tasks without one last, then newest", () => {
    const rows = [
      { ...base, createdAt: "2026-12-01" },
      { ...base, dueOn: "2026-12-20" },
      { ...base, dueOn: "2026-12-18" },
      { ...base, createdAt: "2026-12-12" },
    ];
    expect([...rows].sort(compareTasks).map((r) => r.dueOn ?? r.createdAt)).toEqual([
      "2026-12-18",
      "2026-12-20",
      "2026-12-12",
      "2026-12-01",
    ]);
  });
});

describe("comparePressing", () => {
  const base = { open: true, priority: "standard" as const, dueOn: null, createdAt: "2026-12-10" };
  it("puts what is due by today before Urgent work, the oldest first", () => {
    const rows = [
      { ...base, priority: "urgent" as const },
      { ...base, dueOn: "2026-12-30" },
      { ...base, dueOn: "2026-12-29" },
      { ...base, dueOn: "2026-12-20" },
    ];
    expect([...rows].sort(comparePressing("2026-12-29")).map((r) => r.dueOn ?? r.priority)).toEqual(
      ["2026-12-20", "2026-12-29", "urgent", "2026-12-30"],
    );
  });
});

describe("isOverdue", () => {
  it("is an open task past its due day", () => {
    expect(isOverdue({ status: "open", dueOn: "2026-12-14" }, "2026-12-15")).toBe(true);
    expect(isOverdue({ status: "open", dueOn: "2026-12-15" }, "2026-12-15")).toBe(false);
    expect(isOverdue({ status: "done", dueOn: "2026-12-01" }, "2026-12-15")).toBe(false);
    expect(isOverdue({ status: "open", dueOn: null }, "2026-12-15")).toBe(false);
  });
});

describe("nextReminderAt", () => {
  // A fake zone: the UTC hour is the local hour; the window opens at 08:00 next.
  const window = {
    hourOf: (d: Date) => d.getUTCHours(),
    nextWindowStart: (d: Date) => {
      const day = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 8));
      return d.getUTCHours() < 8 ? day : new Date(day.getTime() + 86_400_000);
    },
  };
  it("adds the interval inside the day", () => {
    expect(nextReminderAt(new Date("2026-12-15T10:00:00Z"), 2, window).toISOString()).toBe(
      "2026-12-15T12:00:00.000Z",
    );
  });
  it("moves an evening or night reminder to 08:00", () => {
    expect(nextReminderAt(new Date("2026-12-15T19:00:00Z"), 2, window).toISOString()).toBe(
      "2026-12-16T08:00:00.000Z",
    );
    expect(nextReminderAt(new Date("2026-12-15T22:00:00Z"), 4, window).toISOString()).toBe(
      "2026-12-16T08:00:00.000Z",
    );
  });
});
