import { cn } from "../lib/cn";

/** One stop drawn on the strip, in days of the month (1-based, inclusive). */
export interface MonthStripPeriod {
  fromDay: number;
  toDay: number;
  /** `broken` is red, `other` (no power or another problem) orange (ADR-077). */
  kind: "broken" | "other";
  /** Excluded from billing: a solid day; still billed: a striped one. */
  excluded: boolean;
}

export type MonthStripDay =
  "service" | "future" | "broken-excluded" | "broken-billed" | "other-excluded" | "other-billed";

/** The state of each day; days after `lastDay` (today) are future, unless a stop covers them. */
export function monthStripDays(
  daysInMonth: number,
  lastDay: number | null,
  periods: readonly MonthStripPeriod[],
): MonthStripDay[] {
  const days: MonthStripDay[] = Array.from({ length: daysInMonth }, (_, i) =>
    lastDay !== null && i + 1 > lastDay ? "future" : "service",
  );
  for (const p of periods) {
    const state: MonthStripDay = `${p.kind}-${p.excluded ? "excluded" : "billed"}`;
    for (let d = Math.max(1, p.fromDay); d <= Math.min(daysInMonth, p.toDay); d += 1) {
      days[d - 1] = state;
    }
  }
  return days;
}

const DAY_CLASS: Record<MonthStripDay, string> = {
  service: "bg-success-subtle ring-1 ring-success/30 ring-inset",
  future: "bg-surface-muted",
  "broken-excluded": "bg-danger-solid",
  "broken-billed": "day-billed-danger",
  "other-excluded": "bg-stationary-solid",
  "other-billed": "day-billed-stationary",
};

export interface MonthStripProps {
  daysInMonth: number;
  /** Today's day in the shown month; null for a past month. */
  lastDay?: number | null;
  periods: readonly MonthStripPeriod[];
  /** Text summary read instead of the cells, e.g. "December 2026: 3 days stopped, 2 excluded". */
  label: string;
  size?: "sm" | "md";
  className?: string;
}

/**
 * A month as one row of day cells (Elevator Board, ADR-077): green in service,
 * red broken, orange no power or another problem; solid when the day is
 * excluded from billing, striped when it is still billed.
 */
export function MonthStrip({
  daysInMonth,
  lastDay = null,
  periods,
  label,
  size = "sm",
  className,
}: MonthStripProps) {
  const days = monthStripDays(daysInMonth, lastDay, periods);
  return (
    <div
      role="img"
      aria-label={label}
      data-slot="month-strip"
      className={cn("flex w-full", size === "sm" ? "h-4 gap-px" : "h-6 gap-0.5", className)}
    >
      {days.map((state, i) => (
        <span
          key={i}
          data-day={i + 1}
          data-state={state}
          className={cn("min-w-0 flex-1", DAY_CLASS[state])}
        />
      ))}
    </div>
  );
}
