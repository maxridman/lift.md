/*
 * The calendar's pure rules (ADR-099): meeting repeats, occurrences in a
 * range, reminder times and overlaps. No I/O and no clock: the time zone is
 * passed in as a `Zone` (Chisinau in the services), because a weekly 09:00
 * meeting stays at 09:00 on the wall clock across daylight saving changes.
 */

/** How a meeting repeats (plan Q4: yes, approved by Max 2026-12-29). */
export const REPEAT_KINDS = ["none", "daily", "weekdays", "weekly", "biweekly", "monthly"] as const;
export type RepeatKind = (typeof REPEAT_KINDS)[number];

export const MEETING_STATUSES = ["scheduled", "cancelled"] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];

export const MEETING_ANSWERS = ["pending", "going", "not_going", "maybe"] as const;
export type MeetingAnswer = (typeof MEETING_ANSWERS)[number];

/** Reminder choices, in minutes before the start: at the start, 5, 15, 30 minutes, 1 or 2 hours, 1 day. */
export const REMINDER_CHOICES = [0, 5, 15, 30, 60, 120, 1440] as const;
export type ReminderMinutes = (typeof REMINDER_CHOICES)[number];
/** The organiser's starting value for everyone (plan Q5). */
export const DEFAULT_REMINDERS: readonly ReminderMinutes[] = [15];
export const MAX_REMINDERS = 3;

export const MAX_MEETING_TITLE = 200;
export const MAX_MEETING_DESCRIPTION = 5000;
export const MAX_LOCATION = 300;
export const MAX_GUESTS = 500;
export const MAX_PARTICIPANTS = 50;
/** One occurrence lasts at most 14 days. */
export const MAX_MEETING_DAYS = 14;
export const MAX_REPEAT_COUNT = 365;
/** A task's due time is on a 15-minute step and fills 30 minutes of the day grid. */
export const DUE_STEP_MINUTES = 15;
export const TASK_SLOT_MINUTES = 30;
/** A reminder whose item started more than this long ago is no longer sent (a stopped worker). */
export const REMINDER_GRACE_MINUTES = 5;
/** The calendar reads at most this many days at once (a month view with its edges). */
export const MAX_RANGE_DAYS = 62;

export type IsoDay = string; // "YYYY-MM-DD"

/** A wall-clock moment in the business time zone: the day and minutes after midnight. */
export interface Wall {
  day: IsoDay;
  minute: number;
}

/** The business time zone, passed in by the caller. */
export interface Zone {
  toWall: (instant: Date) => Wall;
  fromWall: (wall: Wall) => Date;
}

export type RepeatRule = {
  kind: RepeatKind;
  /** The last day an occurrence may start on, or null. */
  until: IsoDay | null;
  /** How many occurrences in all, or null. At most one of `until` and `count`. */
  count: number | null;
};

export interface MeetingTimes {
  startsAt: Date;
  endsAt: Date;
  repeat: RepeatRule;
  /** Start days of single cancelled occurrences. */
  skips: ReadonlySet<IsoDay>;
}

export interface Occurrence {
  /** The day the occurrence starts on (business time zone): the key of a skip. */
  day: IsoDay;
  start: Date;
  end: Date;
}

const DAY_MS = 86_400_000;

function dayNumber(day: IsoDay): number {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}

function dayFromNumber(n: number): IsoDay {
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

/** A calendar day plus `days`. */
export function plusDays(day: IsoDay, days: number): IsoDay {
  return dayFromNumber(dayNumber(day) + days);
}

/** Days from `a` to `b` (negative when b is earlier). */
export function daysBetween(a: IsoDay, b: IsoDay): number {
  return dayNumber(b) - dayNumber(a);
}

/** 1 Monday ... 7 Sunday. */
function weekday(day: IsoDay): number {
  const n = (dayNumber(day) + 4) % 7; // 1970-01-01 was a Thursday
  return n === 0 ? 7 : n;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * The n-th day a series could start on (n = 0 is the first day), or null
 * when that step has no occurrence: a weekend in a weekdays series, or a
 * month without the day (the 31st in April) in a monthly one.
 */
function candidate(first: IsoDay, kind: RepeatKind, n: number): IsoDay | null {
  switch (kind) {
    case "none":
      return n === 0 ? first : null;
    case "daily":
      return plusDays(first, n);
    case "weekdays": {
      const day = plusDays(first, n);
      return weekday(day) <= 5 ? day : null;
    }
    case "weekly":
      return plusDays(first, 7 * n);
    case "biweekly":
      return plusDays(first, 14 * n);
    case "monthly": {
      const [y, m, d] = first.split("-").map(Number) as [number, number, number];
      const index = m - 1 + n;
      const year = y + Math.floor(index / 12);
      const month = (index % 12) + 1;
      if (d > daysInMonth(year, month)) return null;
      return `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }
}

/** A ceiling on steps: ten years of days (a monthly series takes far fewer). */
const MAX_STEPS = 3700;

/**
 * Start days of a series from its first day, oldest first, up to `toDay`
 * (included), `until` or `count` real occurrences (steps without one are not
 * counted). Cancelled occurrences still count: cancelling one does not move
 * the end of the series.
 */
export function seriesDays(first: IsoDay, rule: RepeatRule, toDay: IsoDay): IsoDay[] {
  const out: IsoDay[] = [];
  const steps = rule.kind === "none" ? 1 : MAX_STEPS;
  for (let n = 0; n < steps; n += 1) {
    const day = candidate(first, rule.kind, n);
    if (day === null) continue;
    if (day > toDay) break;
    if (rule.until !== null && day > rule.until) break;
    if (rule.count !== null && out.length >= rule.count) break;
    out.push(day);
  }
  return out;
}

/** One start day as an occurrence, with the series' wall-clock start time and length. */
function occurrenceOn(day: IsoDay, m: Omit<MeetingTimes, "skips">, zone: Zone): Occurrence {
  const startWall = zone.toWall(m.startsAt);
  const endWall = zone.toWall(m.endsAt);
  const span = daysBetween(startWall.day, endWall.day);
  return {
    day,
    start: zone.fromWall({ day, minute: startWall.minute }),
    end: zone.fromWall({ day: plusDays(day, span), minute: endWall.minute }),
  };
}

/** The occurrences that overlap [from, to), cancelled ones left out, oldest first. */
export function expandOccurrences(
  m: MeetingTimes,
  range: { from: Date; to: Date },
  zone: Zone,
): Occurrence[] {
  const first = zone.toWall(m.startsAt).day;
  const span = daysBetween(first, zone.toWall(m.endsAt).day);
  const toDay = zone.toWall(range.to).day;
  const fromDay = plusDays(zone.toWall(range.from).day, -span - 1);
  return seriesDays(first, m.repeat, toDay)
    .filter((day) => day >= fromDay && !m.skips.has(day))
    .map((day) => occurrenceOn(day, m, zone))
    .filter((o) => o.start < range.to && o.end > range.from);
}

/** When the last occurrence ends, or null for a series without an end (bounds the range query). */
export function seriesEnd(m: Omit<MeetingTimes, "skips">, zone: Zone): Date | null {
  if (m.repeat.kind === "none") return m.endsAt;
  if (m.repeat.until === null && m.repeat.count === null) return null;
  const first = zone.toWall(m.startsAt).day;
  const days = seriesDays(first, m.repeat, plusDays(first, MAX_STEPS * 31));
  const last = days[days.length - 1];
  return last === undefined ? m.endsAt : occurrenceOn(last, m, zone).end;
}

/** Whether a day is one of the series' start days (an occurrence to cancel or edit from). */
export function isOccurrenceDay(m: Omit<MeetingTimes, "skips">, day: IsoDay, zone: Zone): boolean {
  const first = zone.toWall(m.startsAt).day;
  return seriesDays(first, m.repeat, day).includes(day);
}

/** Two time spans overlap (touching ends do not). */
export function overlaps(a: { start: Date; end: Date }, b: { start: Date; end: Date }): boolean {
  return a.start < b.end && b.start < a.end;
}

export interface ReminderItem {
  /** The meeting or task. */
  itemId: string;
  start: Date;
  reminders: readonly { userId: string; minutes: readonly number[] }[];
}

export interface PendingReminder {
  itemId: string;
  userId: string;
  occurrenceStart: Date;
  minutes: number;
}

/**
 * The reminders to send now: their time (start minus minutes) has come and
 * the item started at most REMINDER_GRACE_MINUTES ago. One set late (a
 * meeting in 5 minutes with a 15-minute reminder) rings at once; after a
 * stopped worker only items that have not started yet ring. The caller
 * records each one sent, so a second run sends nothing.
 */
export function remindersDue(items: readonly ReminderItem[], now: Date): PendingReminder[] {
  const out: PendingReminder[] = [];
  const grace = REMINDER_GRACE_MINUTES * 60_000;
  for (const item of items) {
    if (now.getTime() >= item.start.getTime() + grace) continue;
    for (const person of item.reminders) {
      for (const minutes of person.minutes) {
        if (item.start.getTime() - minutes * 60_000 <= now.getTime()) {
          out.push({
            itemId: item.itemId,
            userId: person.userId,
            occurrenceStart: item.start,
            minutes,
          });
        }
      }
    }
  }
  return out;
}

/** The span a timed task fills on the calendar: its due time and 30 minutes. */
export function taskSlot(dueOn: IsoDay, dueMinute: number, zone: Zone): { start: Date; end: Date } {
  const start = zone.fromWall({ day: dueOn, minute: dueMinute });
  return { start, end: new Date(start.getTime() + TASK_SLOT_MINUTES * 60_000) };
}

/** "HH:MM" from minutes after midnight. */
export function formatMinute(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

/** Minutes after midnight from "HH:MM", or null when it is not a time of day. */
export function parseMinute(text: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}
