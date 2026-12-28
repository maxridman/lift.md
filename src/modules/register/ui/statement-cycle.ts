import { addDays } from "@/platform/dates";

/**
 * How often a contract gets a statement of works (ADR-113), read from its
 * quarterly periods (inclusive days, oldest first). Pure, safe for client
 * components. Months are "YYYY-MM".
 */
export type StatementCycle = "month" | "quarter";
type Period = { from: string; until: string | null };

/** The cycle on `today` and the next change after it, if one is entered. */
export function statementCycle(
  periods: readonly Period[],
  today: string,
): { now: StatementCycle; next: { cycle: StatementCycle; from: string } | null } {
  const current = periods.find((p) => p.from <= today && (p.until === null || p.until >= today));
  if (current) {
    const next = current.until && {
      cycle: "month" as const,
      from: addDays(current.until, 1).slice(0, 7),
    };
    return { now: "quarter", next: next || null };
  }
  const later = periods.find((p) => p.from > today);
  return {
    now: "month",
    next: later ? { cycle: "quarter", from: later.from.slice(0, 7) } : null,
  };
}

/** The first month of the quarter `offset` quarters from the one `today` is in. */
export function quarterStart(today: string, offset = 0): string {
  const quarter = Number(today.slice(0, 4)) * 4 + Math.floor((Number(today.slice(5, 7)) - 1) / 3);
  const at = quarter + offset;
  return `${Math.floor(at / 4)}-${String((at % 4) * 3 + 1).padStart(2, "0")}`;
}

/** The last month of the quarter that starts with `start`. */
export const quarterEnd = (start: string): string =>
  `${start.slice(0, 5)}${String(Number(start.slice(5, 7)) + 2).padStart(2, "0")}`;
