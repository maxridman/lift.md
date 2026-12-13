/**
 * Which off-site database dumps to delete (Phase 5 plan scope 5): keep every
 * dump of the newest 30 dump days, and for each of the 12 months before them
 * the month's earliest dump only. Works on keys, so a day with a rerun keeps
 * one monthly dump, not both.
 */
export const DAILY_KEPT = 30;
export const MONTHLY_KEPT = 12;

export interface DatedDump {
  key: string;
  /** YYYY-MM-DD */
  date: string;
}

export function dumpsToDelete(dumps: readonly DatedDump[]): string[] {
  const sorted = [...dumps].sort(
    (a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key),
  );
  const days = [...new Set(sorted.map((d) => d.date))];
  const daily = new Set(days.slice(-DAILY_KEPT));
  const firstOfMonth = new Map<string, string>();
  for (const dump of sorted) {
    if (daily.has(dump.date)) continue;
    const month = dump.date.slice(0, 7);
    if (!firstOfMonth.has(month)) firstOfMonth.set(month, dump.key);
  }
  const monthly = new Set([...firstOfMonth.values()].slice(-MONTHLY_KEPT));
  return sorted.filter((d) => !daily.has(d.date) && !monthly.has(d.key)).map((d) => d.key);
}
