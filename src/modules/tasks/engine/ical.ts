/**
 * The private calendar link's file (ADR-099, Max 2026-12-29 "Private link,
 * one way"): iCalendar (RFC 5545) written by hand, so no library is needed.
 * Pure: the caller gives the items and the time stamp. Each occurrence of a
 * series is its own event (the CRM already worked out skips, splits and
 * summer time), and times are UTC, so no VTIMEZONE block is needed; the
 * calendar app shows them in its own zone.
 */
export interface FeedEvent {
  /** Unique and stable for this item or occurrence; "@lift.md" is added. */
  uid: string;
  title: string;
  /** An instant, or a day ("2026-12-30") for all-day items. */
  start: Date | string;
  /** After the start; for all-day items the day after the last day. */
  end: Date | string;
  allDay: boolean;
  location: string | null;
  /** Not answered yet, or Maybe. */
  tentative: boolean;
  /** Shown as free time (tasks). */
  free?: boolean;
}

const CRLF = "\r\n";
const MAX_OCTETS = 75;
const UTF8 = new TextEncoder();
const octets = (text: string) => UTF8.encode(text).length;

export function toICalendar(input: {
  name: string;
  stamp: Date;
  events: readonly FeedEvent[];
}): string {
  const stamp = utc(input.stamp);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//lift.md//CRM calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(input.name)}`,
    "X-WR-TIMEZONE:Europe/Chisinau",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
    ...input.events.flatMap((e) => eventLines(e, stamp)),
    "END:VCALENDAR",
  ];
  return lines.map(foldLine).join(CRLF) + CRLF;
}

function eventLines(e: FeedEvent, stamp: string): string[] {
  return [
    "BEGIN:VEVENT",
    `UID:${escapeText(e.uid)}@lift.md`,
    `DTSTAMP:${stamp}`,
    e.allDay ? `DTSTART;VALUE=DATE:${day(e.start)}` : `DTSTART:${utc(e.start)}`,
    e.allDay ? `DTEND;VALUE=DATE:${day(e.end)}` : `DTEND:${utc(e.end)}`,
    `SUMMARY:${escapeText(e.title)}`,
    ...(e.location ? [`LOCATION:${escapeText(e.location)}`] : []),
    `STATUS:${e.tentative ? "TENTATIVE" : "CONFIRMED"}`,
    `TRANSP:${e.free ? "TRANSPARENT" : "OPAQUE"}`,
    "END:VEVENT",
  ];
}

/** "20270105T070000Z". */
function utc(at: Date | string): string {
  const d = typeof at === "string" ? new Date(at) : at;
  return d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

/** "20261230" from a day or an instant's UTC day. */
function day(at: Date | string): string {
  const text = typeof at === "string" ? at : at.toISOString();
  return text.slice(0, 10).replaceAll("-", "");
}

/** TEXT values (RFC 5545 3.3.11): a value can never break out into a new line or property. */
export function escapeText(value: string): string {
  return (
    value
      .replace(/\r\n?/g, "\n")
      .replace(/\t/g, " ")
      .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "")
      .replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,")
      .replace(/\n/g, "\\n")
  );
}

/** Lines longer than 75 octets go on as " "-led lines, never inside a UTF-8 character. */
export function foldLine(line: string): string {
  if (octets(line) <= MAX_OCTETS) return line;
  const parts: string[] = [];
  let current = "";
  let size = 0;
  for (const ch of line) {
    const bytes = octets(ch);
    // The first line holds 75 octets, each next one 74 after its leading space.
    const room = parts.length === 0 ? MAX_OCTETS : MAX_OCTETS - 1;
    if (size + bytes > room) {
      parts.push(current);
      current = "";
      size = 0;
    }
    current += ch;
    size += bytes;
  }
  parts.push(current);
  return parts.map((p, i) => (i === 0 ? p : ` ${p}`)).join(CRLF);
}
