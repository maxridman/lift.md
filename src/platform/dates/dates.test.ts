import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  chisinauInstant,
  chisinauTimeOn,
  chisinauWall,
  monthsBetween,
  addDays,
  lastDayOfMonth,
  endOfDayInChisinau,
  formatDate,
  formatDateTime,
  formatMonth,
  formatListDate,
  formatRelative,
  parseDisplayDate,
  previousMonth,
  chisinauHour,
  todayInChisinau,
  formatLongDay,
} from "./dates";

describe("formatDate (dd.MM.yyyy in every locale, ADR-026)", () => {
  it("formats a business date string without any timezone shift", () => {
    expect(formatDate("2026-01-05")).toBe("05.01.2026");
    expect(formatDate("2028-02-29")).toBe("29.02.2028");
  });

  it("formats an instant as its calendar date in Europe/Chisinau", () => {
    // 23:30 UTC on 31 Dec is already 1 Jan in Chișinău (UTC+2).
    expect(formatDate(new Date("2026-12-31T23:30:00Z"))).toBe("01.01.2027");
    expect(formatDate("2026-12-31T23:30:00Z")).toBe("01.01.2027");
  });

  it("rejects an invalid date instead of printing garbage", () => {
    expect(() => formatDate("2026-13-01")).toThrow(RangeError);
    expect(() => formatDate(new Date("nope"))).toThrow(RangeError);
  });
});

describe("formatDateTime (24 h, Europe/Chisinau)", () => {
  it("uses winter time (UTC+2) in January", () => {
    expect(formatDateTime("2026-01-15T10:05:00Z")).toBe("15.01.2026 12:05");
  });

  it("uses summer time (UTC+3) in July", () => {
    expect(formatDateTime("2026-07-15T10:05:00Z")).toBe("15.07.2026 13:05");
  });

  it("handles the spring-forward night (29 March 2026)", () => {
    expect(formatDateTime("2026-03-29T00:30:00Z")).toBe("29.03.2026 02:30");
    expect(formatDateTime("2026-03-29T01:30:00Z")).toBe("29.03.2026 04:30");
  });

  it("handles the fall-back night (25 October 2026)", () => {
    expect(formatDateTime("2026-10-24T23:30:00Z")).toBe("25.10.2026 02:30");
    expect(formatDateTime("2026-10-25T00:30:00Z")).toBe("25.10.2026 03:30");
  });
});

describe("parseDisplayDate", () => {
  it.each([
    ["05.01.2026", "2026-01-05"],
    ["5.1.2026", "2026-01-05"],
    [" 29.02.2028 ", "2028-02-29"],
  ])("parses %j as %s", (input, expected) => {
    expect(parseDisplayDate(input)).toBe(expected);
  });

  it.each(["", "2026-01-05", "31.02.2026", "29.02.2027", "00.01.2026", "1.1.26", "a.b.c"])(
    "rejects %j",
    (input) => {
      expect(parseDisplayDate(input)).toBeNull();
    },
  );

  it("round-trips any valid business date (property)", () => {
    fc.assert(
      fc.property(
        fc.date({ min: new Date("1990-01-01"), max: new Date("2100-12-31"), noInvalidDate: true }),
        (date) => {
          const iso = date.toISOString().slice(0, 10);
          expect(parseDisplayDate(formatDate(iso))).toBe(iso);
        },
      ),
    );
  });
});

describe("todayInChisinau", () => {
  it("returns the Chișinău calendar date of an instant", () => {
    expect(todayInChisinau(new Date("2026-06-30T21:30:00Z"))).toBe("2026-07-01");
    expect(todayInChisinau(new Date("2026-06-30T20:30:00Z"))).toBe("2026-06-30");
  });
});

describe("formatRelative", () => {
  const now = new Date("2026-12-11T12:00:00Z");

  it("speaks the UI language", () => {
    expect(formatRelative("2026-12-11T09:00:00Z", now, "ro")).toBe("acum 3 ore");
    expect(formatRelative("2026-12-10T12:00:00Z", now, "ru")).toBe("вчера");
    expect(formatRelative("2026-12-11T11:59:30Z", now, "en")).toBe("now");
  });

  it("falls back to the absolute date beyond a week", () => {
    expect(formatRelative("2026-11-01T12:00:00Z", now, "en")).toBe("01.11.2026");
  });
});

describe("endOfDayInChisinau", () => {
  it("is local midnight after the day, in winter (UTC+2) and summer (UTC+3)", () => {
    expect(endOfDayInChisinau("2026-12-20").toISOString()).toBe("2026-12-20T22:00:00.000Z");
    expect(endOfDayInChisinau("2026-07-10").toISOString()).toBe("2026-07-10T21:00:00.000Z");
  });
  it("handles the daylight saving switch days and month ends", () => {
    // DST starts 29.03.2026 and ends 25.10.2026 in Moldova.
    expect(endOfDayInChisinau("2026-03-28").toISOString()).toBe("2026-03-28T22:00:00.000Z");
    expect(endOfDayInChisinau("2026-03-29").toISOString()).toBe("2026-03-29T21:00:00.000Z");
    expect(endOfDayInChisinau("2026-10-25").toISOString()).toBe("2026-10-25T22:00:00.000Z");
    expect(endOfDayInChisinau("2026-12-31").toISOString()).toBe("2026-12-31T22:00:00.000Z");
    expect(todayInChisinau(new Date(endOfDayInChisinau("2026-12-31").getTime()))).toBe(
      "2027-01-01",
    );
  });
  it("refuses a date that doesn't exist", () => {
    expect(() => endOfDayInChisinau("2026-02-30")).toThrow(RangeError);
    expect(() => endOfDayInChisinau("20.12.2026")).toThrow(RangeError);
  });
});

describe("formatMonth and previousMonth", () => {
  it("names a month in each UI language, first letter upper case", () => {
    expect(formatMonth("2026-03", "ro")).toBe("Martie 2026");
    expect(formatMonth("2026-03", "ru")).toMatch(/^Март 2026$/);
    expect(formatMonth("2026-12", "en")).toBe("December 2026");
    expect(() => formatMonth("2026-13", "en")).toThrow(RangeError);
  });

  it("steps back across a year", () => {
    expect(previousMonth("2026-01")).toBe("2025-12");
    expect(previousMonth("2026-10")).toBe("2026-09");
  });
});

describe("lastDayOfMonth and addDays", () => {
  it("knows month lengths, leap years included", () => {
    expect(lastDayOfMonth("2026-11")).toBe("2026-11-30");
    expect(lastDayOfMonth("2026-12")).toBe("2026-12-31");
    expect(lastDayOfMonth("2028-02")).toBe("2028-02-29");
    expect(lastDayOfMonth("2026-02")).toBe("2026-02-28");
  });

  it("adds days across months and years", () => {
    expect(addDays("2026-11-30", 15)).toBe("2026-12-15");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2026-03-29", 0)).toBe("2026-03-29");
  });
});

describe("chisinauHour", () => {
  it("reads the local hour, summer and winter", () => {
    expect(chisinauHour(new Date("2026-06-30T23:30:00Z"))).toBe(2); // UTC+3
    expect(chisinauHour(new Date("2026-12-12T00:10:00Z"))).toBe(2); // UTC+2
  });
});

describe("formatListDate (mail lists, Gmail style, in Chisinau time)", () => {
  const now = new Date("2026-12-13T14:00:00Z"); // 16:00 in Chișinău
  it("shows only the time for today", () => {
    expect(formatListDate("2026-12-13T07:05:00Z", now, "en")).toBe("09:05");
    // 22:30 UTC on 12 Dec is already 13 Dec 00:30 in Chișinău.
    expect(formatListDate("2026-12-12T22:30:00Z", now, "ro")).toBe("00:30");
  });
  it("shows day and short month earlier this year", () => {
    expect(formatListDate("2026-12-12T10:00:00Z", now, "en")).toMatch(/^(12 Dec|Dec 12)/);
    expect(formatListDate("2026-03-02T10:00:00Z", now, "ro")).toMatch(/^2 mar/);
  });
  it("shows dd.MM.yyyy for earlier years", () => {
    expect(formatListDate("2025-12-20T10:00:00Z", now, "ru")).toBe("20.12.2025");
  });
});

describe("chisinauTimeOn", () => {
  it("gives 08:00 Chisinau in winter (UTC+2) and summer (UTC+3)", () => {
    expect(chisinauTimeOn("2026-12-16", 8).toISOString()).toBe("2026-12-16T06:00:00.000Z");
    expect(chisinauTimeOn("2026-07-01", 8).toISOString()).toBe("2026-07-01T05:00:00.000Z");
  });
  it("refuses a bad day or hour", () => {
    expect(() => chisinauTimeOn("2026-02-30", 8)).toThrow(RangeError);
    expect(() => chisinauTimeOn("2026-02-01", 24)).toThrow(RangeError);
  });
});

describe("chisinauWall and chisinauInstant", () => {
  it("reads and builds 09:30 Chisinau in winter and summer", () => {
    expect(chisinauInstant({ day: "2027-01-04", minute: 570 }).toISOString()).toBe(
      "2027-01-04T07:30:00.000Z",
    );
    expect(chisinauInstant({ day: "2027-07-05", minute: 570 }).toISOString()).toBe(
      "2027-07-05T06:30:00.000Z",
    );
    expect(chisinauWall(new Date("2027-07-05T06:30:00.000Z"))).toEqual({
      day: "2027-07-05",
      minute: 570,
    });
  });
  it("round-trips any whole minute (the autumn repeated hour gives its first instance)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 5_000_000 }), (m) => {
        const instant = new Date(Date.UTC(2026, 0, 1) + m * 60_000);
        const back = chisinauInstant(chisinauWall(instant));
        const diff = instant.getTime() - back.getTime();
        return diff === 0 || diff === 3_600_000;
      }),
    );
  });
  it("refuses a bad day or minute", () => {
    expect(() => chisinauInstant({ day: "2026-02-30", minute: 0 })).toThrow(RangeError);
    expect(() => chisinauInstant({ day: "2026-02-01", minute: 1440 })).toThrow(RangeError);
  });
});

describe("monthsBetween", () => {
  it("lists months across a year end, both ends included", () => {
    expect(monthsBetween("2026-11", "2027-02")).toEqual([
      "2026-11",
      "2026-12",
      "2027-01",
      "2027-02",
    ]);
  });
  it("is empty when from is after to", () => {
    expect(monthsBetween("2026-12", "2026-11")).toEqual([]);
  });
});

describe("formatLongDay", () => {
  it("writes the weekday and the date in the reader's language, with a capital", () => {
    expect(formatLongDay("2026-12-29", "en")).toMatch(/^Tuesday,? 29 December 2026$/);
    expect(formatLongDay("2026-12-29", "ro")).toMatch(/^Marți, 29 decembrie 2026$/);
    expect(formatLongDay("2026-12-29", "ru")).toMatch(/^Вторник, 29 декабря 2026/);
  });
});
