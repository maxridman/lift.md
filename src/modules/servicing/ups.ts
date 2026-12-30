import { addDays, type IsoDate, lastDayOfMonth } from "@/platform/dates";

/**
 * When a UPS needs its next full discharge (Max, 2026-12-30, ADR-118): the
 * batteries last longer when they are run down completely every half year.
 * Pure: the services pass the days in.
 */
export const UPS_DISCHARGE_MONTHS = 6;
/** A reminder that brought no discharge is sent again after this many days. */
export const UPS_REMIND_EVERY_DAYS = 7;

/** Six months after `day`; the last day of a shorter month (31 August gives 28 February). */
export function upsDueOn(day: IsoDate): IsoDate {
  const months = Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1 + UPS_DISCHARGE_MONTHS;
  const year = String(Math.floor(months / 12)).padStart(4, "0");
  const month = `${year}-${String((months % 12) + 1).padStart(2, "0")}`;
  const last = lastDayOfMonth(month);
  const same = `${month}-${day.slice(8, 10)}`;
  return same < last ? same : last;
}

/** Whether to remind now of a discharge due on `dueOn`, given the lift's last reminder. */
export function shouldRemindUps(
  dueOn: IsoDate,
  last: { dueOn: IsoDate; sentOn: IsoDate } | undefined,
  today: IsoDate,
): boolean {
  if (dueOn > today) return false;
  if (!last || last.dueOn !== dueOn) return true;
  return addDays(last.sentOn, UPS_REMIND_EVERY_DAYS) <= today;
}
