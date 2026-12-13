/**
 * Which off-site database dumps to delete (Phase 5 plan scope 5): keep the
 * newest 30 days, and for each of the 12 months before them the month's
 * earliest dump. Input and output are dump dates, YYYY-MM-DD.
 */
export const DAILY_KEPT = 30;
export const MONTHLY_KEPT = 12;

export function dumpsToDelete(dates: readonly string[]): string[] {
  const sorted = [...new Set(dates)].sort();
  const daily = new Set(sorted.slice(-DAILY_KEPT));
  const older = sorted.slice(0, Math.max(0, sorted.length - DAILY_KEPT));
  const firstOfMonth = new Map<string, string>();
  for (const date of older) {
    const month = date.slice(0, 7);
    if (!firstOfMonth.has(month)) firstOfMonth.set(month, date);
  }
  const monthly = new Set([...firstOfMonth.values()].slice(-MONTHLY_KEPT));
  return sorted.filter((date) => !daily.has(date) && !monthly.has(date));
}
