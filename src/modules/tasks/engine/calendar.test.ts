import { describe, expect, it } from "vitest";

import {
  daysBetween,
  expandOccurrences,
  formatMinute,
  isOccurrenceDay,
  type MeetingTimes,
  overlaps,
  parseMinute,
  plusDays,
  remindersDue,
  seriesDays,
  seriesEnd,
  taskSlot,
  type Zone,
} from "./calendar";

/*
 * A Chisinau zone for the tests, built on Intl like the services' one: UTC+2
 * in winter, UTC+3 from the last Sunday of March to the last Sunday of
 * October.
 */
const fmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Chisinau",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
function parts(d: Date) {
  return Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
}
function offsetMs(utc: number): number {
  const p = parts(new Date(utc));
  return Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!) - utc;
}
const zone: Zone = {
  toWall(d) {
    const p = parts(d);
    return { day: `${p.year}-${p.month}-${p.day}`, minute: +p.hour! * 60 + +p.minute! };
  },
  fromWall({ day, minute }) {
    const [y, m, d] = day.split("-").map(Number) as [number, number, number];
    const wall = Date.UTC(y, m - 1, d, 0, minute);
    let t = wall - offsetMs(wall);
    t = wall - offsetMs(t);
    return new Date(t);
  },
};
const at = (day: string, hhmm: string) => zone.fromWall({ day, minute: parseMinute(hhmm)! });

function meeting(
  over: Partial<MeetingTimes> & { first: string; from?: string; to?: string; last?: string },
): MeetingTimes {
  return {
    startsAt: at(over.first, over.from ?? "09:00"),
    endsAt: at(over.last ?? over.first, over.to ?? "10:00"),
    repeat: over.repeat ?? { kind: "none", until: null, count: null },
    skips: over.skips ?? new Set(),
  };
}
const range = (from: string, to: string) => ({ from: at(from, "00:00"), to: at(to, "00:00") });

describe("day arithmetic", () => {
  it("adds and counts days across months and leap years", () => {
    expect(plusDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(plusDays("2027-02-28", 1)).toBe("2027-03-01");
    expect(daysBetween("2026-12-29", "2027-01-05")).toBe(7);
  });

  it("reads and writes times of day", () => {
    expect(parseMinute("09:30")).toBe(570);
    expect(parseMinute("24:00")).toBeNull();
    expect(parseMinute("9:30")).toBeNull();
    expect(formatMinute(570)).toBe("09:30");
  });
});

describe("seriesDays", () => {
  it("repeats weekly until a day, the until day included", () => {
    expect(
      seriesDays("2027-01-04", { kind: "weekly", until: "2027-01-25", count: null }, "2027-12-31"),
    ).toEqual(["2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25"]);
  });

  it("repeats every two weeks for a count", () => {
    expect(
      seriesDays("2027-01-04", { kind: "biweekly", until: null, count: 3 }, "2027-12-31"),
    ).toEqual(["2027-01-04", "2027-01-18", "2027-02-01"]);
  });

  it("repeats on weekdays only, from a Friday over the weekend", () => {
    expect(
      seriesDays("2027-01-08", { kind: "weekdays", until: null, count: 4 }, "2027-12-31"),
    ).toEqual(["2027-01-08", "2027-01-11", "2027-01-12", "2027-01-13"]);
  });

  it("starts a weekdays series on a Saturday at the next Monday", () => {
    expect(
      seriesDays("2027-01-09", { kind: "weekdays", until: null, count: 2 }, "2027-12-31"),
    ).toEqual(["2027-01-11", "2027-01-12"]);
  });

  it("repeats monthly on the 31st only in months that have it, not counting the others", () => {
    expect(
      seriesDays("2027-01-31", { kind: "monthly", until: null, count: 4 }, "2028-12-31"),
    ).toEqual(["2027-01-31", "2027-03-31", "2027-05-31", "2027-07-31"]);
  });

  it("repeats monthly across a year end", () => {
    expect(
      seriesDays("2027-11-15", { kind: "monthly", until: null, count: 3 }, "2028-12-31"),
    ).toEqual(["2027-11-15", "2027-12-15", "2028-01-15"]);
  });

  it("stops at the end of the range for a series without an end", () => {
    expect(
      seriesDays("2027-01-01", { kind: "daily", until: null, count: null }, "2027-01-03"),
    ).toEqual(["2027-01-01", "2027-01-02", "2027-01-03"]);
  });

  it("gives one day for a meeting that does not repeat", () => {
    expect(
      seriesDays("2027-01-01", { kind: "none", until: null, count: null }, "2027-12-31"),
    ).toEqual(["2027-01-01"]);
  });
});

describe("expandOccurrences", () => {
  it("keeps a weekly 09:00 meeting at 09:00 Chisinau across the March daylight saving change", () => {
    const m = meeting({ first: "2027-03-22", repeat: { kind: "weekly", until: null, count: 2 } });
    const got = expandOccurrences(m, range("2027-03-01", "2027-04-30"), zone);
    expect(got.map((o) => o.start.toISOString())).toEqual([
      "2027-03-22T07:00:00.000Z", // UTC+2
      "2027-03-29T06:00:00.000Z", // UTC+3 from 28 March 2027
    ]);
    expect(got.map((o) => zone.toWall(o.start).minute)).toEqual([540, 540]);
  });

  it("keeps the wall time across the October change too", () => {
    const m = meeting({ first: "2027-10-25", repeat: { kind: "weekly", until: null, count: 2 } });
    const got = expandOccurrences(m, range("2027-10-01", "2027-11-30"), zone);
    expect(got.map((o) => o.start.toISOString())).toEqual([
      "2027-10-25T06:00:00.000Z", // UTC+3 until 31 October 2027
      "2027-11-01T07:00:00.000Z", // UTC+2
    ]);
  });

  it("leaves out a cancelled occurrence but keeps the series' end", () => {
    const m = meeting({
      first: "2027-01-04",
      repeat: { kind: "weekly", until: null, count: 3 },
      skips: new Set(["2027-01-11"]),
    });
    const got = expandOccurrences(m, range("2027-01-01", "2027-02-28"), zone);
    expect(got.map((o) => o.day)).toEqual(["2027-01-04", "2027-01-18"]);
  });

  it("includes an occurrence that started before the range and runs into it", () => {
    const m = meeting({
      first: "2027-01-04",
      last: "2027-01-05",
      from: "22:00",
      to: "02:00",
      repeat: { kind: "daily", until: null, count: null },
    });
    const got = expandOccurrences(m, range("2027-01-10", "2027-01-11"), zone);
    expect(got.map((o) => o.day)).toEqual(["2027-01-09", "2027-01-10"]);
    expect(zone.toWall(got[0]!.end)).toEqual({ day: "2027-01-10", minute: 120 });
  });

  it("returns a single meeting only when it overlaps the range", () => {
    const m = meeting({ first: "2027-01-04" });
    expect(expandOccurrences(m, range("2027-01-05", "2027-01-06"), zone)).toEqual([]);
    expect(expandOccurrences(m, range("2027-01-04", "2027-01-05"), zone)).toHaveLength(1);
  });
});

describe("seriesEnd and isOccurrenceDay", () => {
  it("ends a counted series at its last occurrence's end", () => {
    const m = meeting({ first: "2027-01-04", repeat: { kind: "weekly", until: null, count: 3 } });
    expect(seriesEnd(m, zone)?.toISOString()).toBe(at("2027-01-18", "10:00").toISOString());
  });

  it("has no end for an open series, and its own end for a single meeting", () => {
    const open = meeting({
      first: "2027-01-04",
      repeat: { kind: "daily", until: null, count: null },
    });
    expect(seriesEnd(open, zone)).toBeNull();
    const single = meeting({ first: "2027-01-04" });
    expect(seriesEnd(single, zone)).toEqual(single.endsAt);
  });

  it("knows the days a series starts on", () => {
    const m = meeting({
      first: "2027-01-04",
      repeat: { kind: "weekly", until: null, count: null },
    });
    expect(isOccurrenceDay(m, "2027-01-18", zone)).toBe(true);
    expect(isOccurrenceDay(m, "2027-01-19", zone)).toBe(false);
    expect(isOccurrenceDay(m, "2027-01-03", zone)).toBe(false);
  });
});

describe("remindersDue", () => {
  const start = at("2027-01-04", "09:00");
  const items = [
    {
      itemId: "m1",
      start,
      reminders: [
        { userId: "u1", minutes: [15, 1440] },
        { userId: "u2", minutes: [0] },
      ],
    },
  ];

  it("sends a reminder once its time has come", () => {
    expect(remindersDue(items, at("2027-01-04", "08:44")).map((r) => r.minutes)).toEqual([1440]);
    expect(remindersDue(items, at("2027-01-04", "08:45")).map((r) => r.minutes)).toEqual([
      15, 1440,
    ]);
  });

  it("sends the at-start reminder at the start and up to five minutes after", () => {
    expect(remindersDue(items, at("2027-01-04", "09:04")).map((r) => r.userId)).toContain("u2");
    expect(remindersDue(items, at("2027-01-04", "09:05"))).toEqual([]);
  });

  it("sends nothing for a meeting that started long ago (a stopped worker)", () => {
    expect(remindersDue(items, at("2027-01-04", "11:00"))).toEqual([]);
  });
});

describe("overlaps and taskSlot", () => {
  it("does not count touching meetings as overlapping", () => {
    const a = { start: at("2027-01-04", "09:00"), end: at("2027-01-04", "10:00") };
    const b = { start: at("2027-01-04", "10:00"), end: at("2027-01-04", "11:00") };
    const c = { start: at("2027-01-04", "09:30"), end: at("2027-01-04", "09:45") };
    expect(overlaps(a, b)).toBe(false);
    expect(overlaps(a, c)).toBe(true);
  });

  it("fills 30 minutes from a task's due time", () => {
    const slot = taskSlot("2027-01-04", 870, zone);
    expect(zone.toWall(slot.start)).toEqual({ day: "2027-01-04", minute: 870 });
    expect(slot.end.getTime() - slot.start.getTime()).toBe(30 * 60_000);
  });
});
