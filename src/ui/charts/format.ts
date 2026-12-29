import { formatMoney, formatNumber, formatPercentBp } from "@/platform/money";
import type { ChartFormat } from "./types";

export function formatValue(value: number, format: ChartFormat = "number"): string {
  if (typeof format === "object") return format.value(value);
  if (format === "money") return formatMoney(Math.round(value));
  if (format === "percent") return formatPercentBp(Math.round(value));
  return formatNumber(value);
}

/** Short axis ticks: 12 500 000 bani -> "125 k". */
export function formatAxis(value: number, format: ChartFormat = "number"): string {
  if (typeof format === "object") return format.axis(value);
  const v = format === "money" ? value / 100 : format === "percent" ? value / 100 : value;
  const abs = Math.abs(v);
  if (abs >= 1_000_000)
    return `${formatNumber(v / 1_000_000, { fractionDigits: 1 }).replace(/,0$/, "")}\u00a0M`;
  if (abs >= 10_000) return `${formatNumber(Math.round(v / 1000))}\u00a0k`;
  return format === "percent" ? `${formatNumber(v)}\u00a0%` : formatNumber(Math.round(v));
}

export const SERIES_COLORS = [
  "--chart-1",
  "--chart-2",
  "--chart-3",
  "--chart-4",
  "--chart-5",
] as const;

/** Fixed order, never cycled: a 6th series is a design error (fold into "Other"). */
export function seriesColor(index: number): string {
  const token = SERIES_COLORS[index];
  if (!token)
    throw new Error(
      `Charts support at most ${SERIES_COLORS.length} series; fold the rest into "Other".`,
    );
  return `var(${token})`;
}
