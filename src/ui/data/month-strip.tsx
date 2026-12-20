import { cn } from "../lib/cn";

/** One stop drawn on the strip, in days of the month (1-based, inclusive). */
export interface MonthStripPeriod {
  fromDay: number;
  toDay: number;
  /** Excluded from billing: a red day; still billed: a yellow one (ADR-077). */
  excluded: boolean;
  /** Shown on hover over the stop's days, e.g. the reason and its billing. */
  hint?: string;
}

export type MonthStripDay = "service" | "future" | "excluded" | "billed";

interface Cell {
  state: MonthStripDay;
  hint?: string;
}

function monthStripCells(
  daysInMonth: number,
  lastDay: number | null,
  periods: readonly MonthStripPeriod[],
): Cell[] {
  const cells: Cell[] = Array.from({ length: daysInMonth }, (_, i) => ({
    state: lastDay !== null && i + 1 > lastDay ? "future" : "service",
  }));
  for (const p of periods) {
    const cell: Cell = { state: p.excluded ? "excluded" : "billed", hint: p.hint };
    for (let d = Math.max(1, p.fromDay); d <= Math.min(daysInMonth, p.toDay); d += 1) {
      cells[d - 1] = cell;
    }
  }
  return cells;
}

/** The state of each day; days after `lastDay` (today) are future, unless a stop covers them. */
export function monthStripDays(
  daysInMonth: number,
  lastDay: number | null,
  periods: readonly MonthStripPeriod[],
): MonthStripDay[] {
  return monthStripCells(daysInMonth, lastDay, periods).map((c) => c.state);
}

const DAY_CLASS: Record<MonthStripDay, string> = {
  service: "bg-success-subtle ring-1 ring-success/30 ring-inset",
  future: "bg-surface-muted",
  excluded: "bg-danger-solid",
  billed: "bg-stop-billed ring-1 ring-warning ring-inset",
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
 * A month as one row of day cells (Elevator Board, ADR-077, amended
 * 2026-12-20): green worked and billed, red stopped and excluded from billing,
 * yellow stopped but still billed, grey a day still to come. The stop's
 * reason is in its hover hint, not in the colour.
 */
export function MonthStrip({
  daysInMonth,
  lastDay = null,
  periods,
  label,
  size = "sm",
  className,
}: MonthStripProps) {
  const cells = monthStripCells(daysInMonth, lastDay, periods);
  return (
    <div
      role="img"
      aria-label={label}
      data-slot="month-strip"
      className={cn("flex w-full", size === "sm" ? "h-4 gap-px" : "h-6 gap-0.5", className)}
    >
      {cells.map((cell, i) => (
        <span
          key={i}
          data-day={i + 1}
          data-state={cell.state}
          title={cell.hint}
          className={cn("min-w-0 flex-1", DAY_CLASS[cell.state])}
        />
      ))}
    </div>
  );
}
