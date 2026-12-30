import { addDays, chisinauHour, chisinauTimeOn, todayInChisinau } from "@/platform/dates";

/**
 * A person's quiet hours for Telegram notices and pushes (ADR-097, ADR-119): minutes after
 * Chisinau midnight, 30-minute steps; From after To spans midnight
 * (20:00 to 08:00). Pure: the caller passes the clock.
 */
export interface QuietHours {
  quietEnabled: boolean;
  quietFrom: number;
  quietTo: number;
}

const MINUTE = 60_000;

/** Minutes after Chisinau midnight at `now` (Chisinau is a whole-hour offset from UTC). */
export function chisinauMinuteOfDay(now: Date): number {
  return chisinauHour(now) * 60 + now.getUTCMinutes();
}

export function isQuiet(hours: QuietHours, now: Date): boolean {
  if (!hours.quietEnabled || hours.quietFrom === hours.quietTo) return false;
  const m = chisinauMinuteOfDay(now);
  return hours.quietFrom < hours.quietTo
    ? m >= hours.quietFrom && m < hours.quietTo
    : m >= hours.quietFrom || m < hours.quietTo;
}

/** When the quiet hours that hold `now` end; null when `now` is not quiet. */
export function quietUntil(hours: QuietHours, now: Date): Date | null {
  if (!isQuiet(hours, now)) return null;
  const today = todayInChisinau(now);
  const day = chisinauMinuteOfDay(now) < hours.quietTo ? today : addDays(today, 1);
  const start = chisinauTimeOn(day, Math.floor(hours.quietTo / 60));
  return new Date(start.getTime() + (hours.quietTo % 60) * MINUTE);
}

/** The burst window: at most `limit` notices are sent in it (ADR-097). */
export const BURST_WINDOW_MS = 10 * MINUTE;

/** Whether one more notice fits: `sent` is how many went out in the window; null limit = none. */
export function fitsBurst(limit: number | null, sent: number): boolean {
  return limit === null || sent < limit;
}
