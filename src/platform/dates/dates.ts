/**
 * Date helpers (ADR-026, docs/DATABASE.md 1): business dates are "YYYY-MM-DD"
 * strings shown as dd.MM.yyyy; instants are shown in Europe/Chisinau, 24 h.
 * Components never call toLocaleString themselves.
 */
export const BUSINESS_TIME_ZONE = "Europe/Chisinau";

export type IsoDate = string; // "YYYY-MM-DD"
export type UiLocale = "ro" | "ru" | "en";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const intlLocale: Record<UiLocale, string> = { ro: "ro-MD", ru: "ru-MD", en: "en-MD" };

const partsFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: BUSINESS_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

function toInstant(value: Date | string): Date {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new RangeError(`Invalid date: ${String(value)}`);
  return date;
}

function chisinauParts(instant: Date) {
  const parts = Object.fromEntries(
    partsFormatter.formatToParts(instant).map((part) => [part.type, part.value]),
  );
  return {
    year: parts.year as string,
    month: parts.month as string,
    day: parts.day as string,
    hour: parts.hour as string,
    minute: parts.minute as string,
  };
}

/** dd.MM.yyyy. A "YYYY-MM-DD" business date is shown as is; an instant in Chișinău time. */
export function formatDate(value: Date | string): string {
  if (typeof value === "string") {
    const match = ISO_DATE.exec(value);
    if (match) {
      const [, year, month, day] = match as unknown as [string, string, string, string];
      if (!isValidCalendarDate(Number(year), Number(month), Number(day))) {
        throw new RangeError(`Invalid date: ${value}`);
      }
      return `${day}.${month}.${year}`;
    }
  }
  const { year, month, day } = chisinauParts(toInstant(value));
  return `${day}.${month}.${year}`;
}

/** dd.MM.yyyy HH:mm in Chișinău time. */
export function formatDateTime(value: Date | string): string {
  const { year, month, day, hour, minute } = chisinauParts(toInstant(value));
  return `${day}.${month}.${year} ${hour}:${minute}`;
}

/** A day in words with its weekday, e.g. "Marți, 29 decembrie 2026" (a page's opening line). */
export function formatLongDay(day: IsoDate, locale: UiLocale): string {
  // "en-MD" would put the month before the day.
  const text = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : intlLocale[locale], {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(`${day}T00:00:00Z`));
  return text.charAt(0).toLocaleUpperCase(intlLocale[locale]) + text.slice(1);
}

/** The Chișinău calendar date of an instant, as "YYYY-MM-DD". */
/** The hour (0 to 23) in Chisinau at `now`, for nightly jobs. */
export function chisinauHour(now: Date): number {
  return Number(chisinauParts(now).hour);
}

export function todayInChisinau(now: Date): IsoDate {
  const { year, month, day } = chisinauParts(now);
  return `${year}-${month}-${day}`;
}

/** Parses dd.MM.yyyy (or d.M.yyyy) into "YYYY-MM-DD"; null if not a real date. */
export function parseDisplayDate(input: string): IsoDate | null {
  const match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(input.trim());
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (!isValidCalendarDate(year, month, day)) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
  ["second", 1],
];
const dayMonthFormatters = new Map<UiLocale, Intl.DateTimeFormat>();

/**
 * Mail lists, like Gmail: the time (HH:mm) for today, "12 Dec" earlier this
 * year, dd.MM.yyyy before that. Days and years are Chișinău calendar days.
 */
export function formatListDate(value: Date | string, now: Date, locale: UiLocale): string {
  const instant = toInstant(value);
  const at = chisinauParts(instant);
  const today = chisinauParts(now);
  if (at.year !== today.year) return `${at.day}.${at.month}.${at.year}`;
  if (at.month === today.month && at.day === today.day) return `${at.hour}:${at.minute}`;
  let formatter = dayMonthFormatters.get(locale);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(intlLocale[locale], {
      timeZone: BUSINESS_TIME_ZONE,
      day: "numeric",
      month: "short",
    });
    dayMonthFormatters.set(locale, formatter);
  }
  return formatter.format(instant);
}

const RELATIVE_LIMIT_SECONDS = 7 * 86_400;

/** "acum 3 ore" / "вчера" / "now"; older than a week falls back to dd.MM.yyyy. */
export function formatRelative(value: Date | string, now: Date, locale: UiLocale): string {
  const instant = toInstant(value);
  const seconds = Math.round((instant.getTime() - now.getTime()) / 1000);
  if (Math.abs(seconds) >= RELATIVE_LIMIT_SECONDS) return formatDate(instant);
  const formatter = new Intl.RelativeTimeFormat(intlLocale[locale], { numeric: "auto" });
  for (const [unit, size] of RELATIVE_UNITS) {
    if (Math.abs(seconds) >= size || unit === "second") {
      const amount = unit === "second" && Math.abs(seconds) < 45 ? 0 : Math.round(seconds / size);
      return formatter.format(amount, unit);
    }
  }
  return formatDate(instant);
}

function chisinauOffsetMs(instant: number): number {
  const p = chisinauParts(new Date(instant));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return asUtc - Math.floor(instant / 60_000) * 60_000;
}

/**
 * The instant a business day ends in Chișinău (midnight that starts the next
 * day), so something "valid through 20.12.2026" stops at 21.12.2026 00:00
 * local time, across daylight saving changes.
 */
export function endOfDayInChisinau(day: IsoDate): Date {
  const match = ISO_DATE.exec(day);
  if (!match || !isValidCalendarDate(+match[1]!, +match[2]!, +match[3]!)) {
    throw new RangeError(`Invalid date: ${day}`);
  }
  const midnightUtc = Date.UTC(+match[1]!, +match[2]! - 1, +match[3]! + 1);
  let instant = midnightUtc - chisinauOffsetMs(midnightUtc);
  const corrected = midnightUtc - chisinauOffsetMs(instant);
  if (corrected !== instant) instant = corrected;
  return new Date(instant);
}

/** The instant a Chișinău wall-clock hour starts on a business day (08:00 on 16.12.2026), across daylight saving changes. */
export function chisinauTimeOn(day: IsoDate, hour: number): Date {
  const match = ISO_DATE.exec(day);
  if (!match || !isValidCalendarDate(+match[1]!, +match[2]!, +match[3]!)) {
    throw new RangeError(`Invalid date: ${day}`);
  }
  if (!Number.isInteger(hour) || hour < 0 || hour > 23)
    throw new RangeError(`Invalid hour: ${hour}`);
  const wallUtc = Date.UTC(+match[1]!, +match[2]! - 1, +match[3]!, hour);
  let instant = wallUtc - chisinauOffsetMs(wallUtc);
  const corrected = wallUtc - chisinauOffsetMs(instant);
  if (corrected !== instant) instant = corrected;
  return new Date(instant);
}

/** A Chișinău wall-clock moment: the business day and minutes after midnight (the calendar's zone, ADR-099). */
export function chisinauWall(instant: Date): { day: IsoDate; minute: number } {
  const { year, month, day, hour, minute } = chisinauParts(toInstant(instant));
  return { day: `${year}-${month}-${day}`, minute: Number(hour) * 60 + Number(minute) };
}

/**
 * The instant of a Chișinău wall-clock moment (09:30 on 29.03.2027), across
 * daylight saving changes. A time that does not exist (03:30 on the spring
 * change day) comes out an hour later on the wall; a time that happens twice
 * (the autumn change) is the first one.
 */
export function chisinauInstant(wall: { day: IsoDate; minute: number }): Date {
  const match = ISO_DATE.exec(wall.day);
  if (!match || !isValidCalendarDate(+match[1]!, +match[2]!, +match[3]!)) {
    throw new RangeError(`Invalid date: ${wall.day}`);
  }
  if (!Number.isInteger(wall.minute) || wall.minute < 0 || wall.minute >= 1440)
    throw new RangeError(`Invalid minute: ${wall.minute}`);
  const wallUtc = Date.UTC(+match[1]!, +match[2]! - 1, +match[3]!, 0, wall.minute);
  let instant = wallUtc - chisinauOffsetMs(wallUtc);
  const corrected = wallUtc - chisinauOffsetMs(instant);
  if (corrected !== instant) instant = corrected;
  return new Date(instant);
}

/** Every "YYYY-MM" month from `from` to `to`, both included, oldest first (empty when from is after to). */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number) as [number, number];
  const [ty, tm] = to.split("-").map(Number) as [number, number];
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m === 13) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/** "YYYY-MM" as "martie 2026" / "март 2026" / "March 2026", first letter upper case. */
export function formatMonth(month: string, locale: UiLocale): string {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!match) throw new RangeError(`Invalid month: ${month}`);
  const text = new Intl.DateTimeFormat(intlLocale[locale], {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  }).format(new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1)));
  const clean = text.replace(/\s*г\.$/, "");
  return clean.charAt(0).toLocaleUpperCase(intlLocale[locale]) + clean.slice(1);
}

/** "Martie 2027", or for several months of one year "Ianuarie – martie 2027". */
export function formatMonthRange(from: string, to: string, locale: UiLocale): string {
  const last = formatMonth(to, locale);
  if (from === to) return last;
  const first = formatMonth(from, locale);
  const start = from.slice(0, 4) === to.slice(0, 4) ? first.replace(/\s*\d{4}$/, "") : first;
  // Only English writes months with a capital inside a phrase.
  return `${start} – ${locale === "en" ? last : last.charAt(0).toLowerCase() + last.slice(1)}`;
}

/** The month before a "YYYY-MM" month. */
export function previousMonth(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/** The last calendar day of a "YYYY-MM" month. */
export function lastDayOfMonth(month: string): IsoDate {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const day = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(day).padStart(2, "0")}` as IsoDate;
}

/** A calendar day plus `days` (may be negative). */
export function addDays(day: string, days: number): IsoDate {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10) as IsoDate;
}
