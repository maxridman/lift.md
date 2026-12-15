import { addDays, type IsoDate } from "@/platform/dates";

/**
 * Rosters (CRM revision 2 PR C, ADR-081): one entry per person and day (a
 * maintenance visit on a lift) or per person and date range (an installer on
 * a project). Pure rules, no I/O.
 */
export const TEAMS = ["maintenance", "installation"] as const;
export type Team = (typeof TEAMS)[number];

/** Stored states. "Missed" is not stored: a planned visit whose day has passed. */
export const ENTRY_STATUSES = ["planned", "visited", "cancelled"] as const;
export type EntryStatus = (typeof ENTRY_STATUSES)[number];
export type ShownStatus = EntryStatus | "missed";

/** Longest installation stretch one assignment may cover, in days. */
export const MAX_CREW_DAYS = 92;
export const WEEK_DAYS = 7;

export function shownStatus(
  entry: { status: EntryStatus; team: Team; endOn: IsoDate },
  today: IsoDate,
): ShownStatus {
  if (entry.status === "planned" && entry.team === "maintenance" && entry.endOn < today) {
    return "missed";
  }
  return entry.status;
}

/** The Monday of the week that holds `day` (weeks start on Monday in Moldova). */
export function weekStart(day: IsoDate): IsoDate {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(day, -((weekday + 6) % 7));
}

/** The seven days from `monday`. */
export function weekOf(monday: IsoDate): IsoDate[] {
  return Array.from({ length: WEEK_DAYS }, (_, i) => addDays(monday, i));
}

/** Days from `startOn` to `endOn`, both included. */
export function spanDays(startOn: IsoDate, endOn: IsoDate): number {
  const ms = Date.parse(`${endOn}T00:00:00Z`) - Date.parse(`${startOn}T00:00:00Z`);
  return Math.round(ms / 86_400_000) + 1;
}

/** Whether an entry covers `day`. */
export function covers(entry: { startOn: IsoDate; endOn: IsoDate }, day: IsoDate): boolean {
  return entry.startOn <= day && day <= entry.endOn;
}
