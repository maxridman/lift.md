import { describe, expect, it } from "vitest";

import { escapeText, foldLine, type FeedEvent, toICalendar } from "./ical";

const STAMP = new Date("2026-12-29T10:15:30.000Z");

const meeting: FeedEvent = {
  uid: "m-0193f1c2-2027-01-05",
  title: "Planning",
  start: new Date("2027-01-05T07:00:00.000Z"),
  end: new Date("2027-01-05T08:00:00.000Z"),
  allDay: false,
  location: "Office, room 2",
  tentative: false,
};

const lines = (ics: string) => ics.split("\r\n");

describe("toICalendar", () => {
  it("writes a calendar with CRLF lines, a name and one VEVENT per item", () => {
    const ics = toICalendar({ name: "lift.md CRM", stamp: STAMP, events: [meeting] });
    expect(/[^\r]\n/.test(ics)).toBe(false);
    expect(lines(ics)).toEqual([
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//lift.md//CRM calendar//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "X-WR-CALNAME:lift.md CRM",
      "X-WR-TIMEZONE:Europe/Chisinau",
      "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
      "X-PUBLISHED-TTL:PT1H",
      "BEGIN:VEVENT",
      "UID:m-0193f1c2-2027-01-05@lift.md",
      "DTSTAMP:20261229T101530Z",
      "DTSTART:20270105T070000Z",
      "DTEND:20270105T080000Z",
      "SUMMARY:Planning",
      "LOCATION:Office\\, room 2",
      "STATUS:CONFIRMED",
      "TRANSP:OPAQUE",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ]);
  });

  it("writes all-day items as dates with an end day after the last", () => {
    const ics = toICalendar({
      name: "x",
      stamp: STAMP,
      events: [
        {
          uid: "t-1",
          title: "Send the acts",
          start: "2026-12-30",
          end: "2026-12-31",
          allDay: true,
          location: null,
          tentative: false,
          free: true,
        },
      ],
    });
    expect(lines(ics)).toEqual(
      expect.arrayContaining([
        "DTSTART;VALUE=DATE:20261230",
        "DTEND;VALUE=DATE:20261231",
        "TRANSP:TRANSPARENT",
      ]),
    );
    expect(ics).not.toContain("LOCATION");
  });

  it("marks unanswered and Maybe meetings as tentative", () => {
    const ics = toICalendar({ name: "x", stamp: STAMP, events: [{ ...meeting, tentative: true }] });
    expect(lines(ics)).toContain("STATUS:TENTATIVE");
  });

  it("escapes text and never lets a value start a new property", () => {
    const ics = toICalendar({
      name: "a;b",
      stamp: STAMP,
      events: [{ ...meeting, title: "Line 1\r\nEND:VCALENDAR\\x", location: null }],
    });
    expect(lines(ics)).toContain("SUMMARY:Line 1\\nEND:VCALENDAR\\\\x");
    expect(lines(ics)).toContain("X-WR-CALNAME:a\\;b");
    expect(lines(ics).filter((l) => l === "END:VCALENDAR")).toHaveLength(1);
  });

  it("writes an empty calendar when nothing is planned", () => {
    const ics = toICalendar({ name: "x", stamp: STAMP, events: [] });
    expect(ics).not.toContain("BEGIN:VEVENT");
    expect(lines(ics).at(-2)).toBe("END:VCALENDAR");
  });
});

describe("escapeText", () => {
  it("escapes backslash, semicolon, comma and line breaks", () => {
    expect(escapeText("a\\b;c,d\ne\r\nf")).toBe("a\\\\b\\;c\\,d\\ne\\nf");
  });

  it("turns tabs into spaces and drops other control characters", () => {
    expect(escapeText("a\u0000b\u0007c\td")).toBe("abc d");
  });
});

describe("foldLine", () => {
  it("keeps short lines as they are", () => {
    expect(foldLine("SUMMARY:short")).toBe("SUMMARY:short");
  });

  it("folds at 75 octets without splitting a UTF-8 character", () => {
    const line = `SUMMARY:${"ă".repeat(60)}`;
    const parts = foldLine(line).split("\r\n");
    expect(parts.length).toBeGreaterThan(1);
    for (const [i, part] of parts.entries()) {
      expect(Buffer.byteLength(part, "utf8")).toBeLessThanOrEqual(75);
      if (i > 0) expect(part.startsWith(" ")).toBe(true);
    }
    expect(parts.map((p, i) => (i === 0 ? p : p.slice(1))).join("")).toBe(line);
  });
});
