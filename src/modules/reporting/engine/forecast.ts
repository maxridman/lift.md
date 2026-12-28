import { roundDiv } from "@/platform/money/arith";

import { addMonths, type Day, monthOf } from "./calendar";

/**
 * Budget forecast for the current month and the next two (ADR-060, plan
 * question 2; a default until Max answers). Inflows: contracted servicing fees,
 * paid the month after the service month and only for months not billed yet
 * (the current month's money comes from last month's statements, which are
 * receivables), a quarterly contract's three months with the quarter's last
 * one; open receivables by due month; sales milestones by when they
 * fall due. Outflow: the average monthly spending per bank category over the
 * last three complete months. Overdue receivables are "at risk" and left out.
 */
export const FORECAST_MONTHS = 3;
const SPENDING_MONTHS = 3;

export interface FeeRow {
  contractId: string;
  fromDay: Day;
  /** Exclusive; null while open-ended. */
  untilDay: Day | null;
  monthlyFeeBani: bigint;
}

/** Days when a contract gets one statement per calendar quarter (ADR-113). */
export interface QuarterlyRow {
  contractId: string;
  fromDay: Day;
  /** Exclusive; null while open-ended. */
  untilDay: Day | null;
}

export interface MilestoneRow {
  amountBani: bigint;
  dueKind: "signing" | "stage" | "date";
  dueOn: Day | null;
  /** The day a signing or stage milestone fell due, if it has. */
  dueReachedOn: Day | null;
}

export interface DebitRow {
  month: Day;
  /** A category code, or a "~" key for uncategorized lines. */
  categoryKey: string;
  amountBani: bigint;
}

export interface ForecastInput {
  today: Day;
  fees: readonly FeeRow[];
  quarterly: readonly QuarterlyRow[];
  /** Open (unpaid) receivables. */
  receivables: readonly { dueDate: Day; outstandingBani: bigint }[];
  milestones: readonly MilestoneRow[];
  debits: readonly DebitRow[];
  /** Categories that are not spending (own transfers). */
  excludedCategories: readonly string[];
}

export interface ForecastMonth {
  month: Day;
  feesBani: bigint;
  receivablesBani: bigint;
  milestonesBani: bigint;
  outflowBani: bigint;
  netBani: bigint;
}

export interface Forecast {
  months: ForecastMonth[];
  atRiskBani: bigint;
  unscheduledMilestonesBani: bigint;
  spendingByCategory: { categoryKey: string; monthlyBani: bigint }[];
  /** Uncategorized debits in the averaging window (not in the outflow). */
  uncategorizedDebitsBani: bigint;
}

const inForce = (row: { fromDay: Day; untilDay: Day | null }, day: Day) =>
  row.fromDay <= day && (row.untilDay === null || row.untilDay > day);

/** The fees billed with a service month (its first day). */
function billedFees(input: ForecastInput, month: Day): bigint {
  const quarterly = new Set(
    input.quarterly.filter((q) => inForce(q, month)).map((q) => q.contractId),
  );
  const closesQuarter = Number(month.slice(5, 7)) % 3 === 0;
  const quarter = closesQuarter ? [addMonths(month, -2), addMonths(month, -1), month] : [];
  return input.fees.reduce((sum, fee) => {
    const months = quarterly.has(fee.contractId) ? quarter : [month];
    return sum + fee.monthlyFeeBani * BigInt(months.filter((m) => inForce(fee, m)).length);
  }, 0n);
}

export function forecast(input: ForecastInput): Forecast {
  const current = monthOf(input.today);
  const months = Array.from({ length: FORECAST_MONTHS }, (_, i) => addMonths(current, i));
  const last = months[months.length - 1]!;
  const index = (day: Day) => months.indexOf(monthOf(day));

  const receivables = months.map(() => 0n);
  let atRiskBani = 0n;
  for (const r of input.receivables) {
    if (r.outstandingBani <= 0n) continue;
    if (r.dueDate < input.today) atRiskBani += r.outstandingBani;
    else if (index(r.dueDate) >= 0) receivables[index(r.dueDate)]! += r.outstandingBani;
  }

  const milestones = months.map(() => 0n);
  let unscheduledMilestonesBani = 0n;
  for (const m of input.milestones) {
    const day = m.dueKind === "date" ? m.dueOn : m.dueReachedOn;
    if (day === null) unscheduledMilestonesBani += m.amountBani;
    else if (day < current) milestones[0]! += m.amountBani;
    else if (monthOf(day) <= last) milestones[index(day)]! += m.amountBani;
  }

  const windowStart = addMonths(current, -SPENDING_MONTHS);
  const totals = new Map<string, bigint>();
  let uncategorizedDebitsBani = 0n;
  for (const d of input.debits) {
    if (d.month < windowStart || d.month >= current) continue;
    if (d.categoryKey.startsWith("~")) uncategorizedDebitsBani += d.amountBani;
    else if (!input.excludedCategories.includes(d.categoryKey)) {
      totals.set(d.categoryKey, (totals.get(d.categoryKey) ?? 0n) + d.amountBani);
    }
  }
  const spendingByCategory = [...totals.entries()]
    .map(([categoryKey, total]) => ({
      categoryKey,
      monthlyBani: roundDiv(total, BigInt(SPENDING_MONTHS)),
    }))
    .sort((a, b) =>
      a.monthlyBani === b.monthlyBani
        ? a.categoryKey.localeCompare(b.categoryKey)
        : a.monthlyBani > b.monthlyBani
          ? -1
          : 1,
    );
  const outflowBani = spendingByCategory.reduce((s, c) => s + c.monthlyBani, 0n);

  return {
    months: months.map((month, i) => {
      const feesBani = i === 0 ? 0n : billedFees(input, addMonths(month, -1));
      const inflow = feesBani + receivables[i]! + milestones[i]!;
      return {
        month,
        feesBani,
        receivablesBani: receivables[i]!,
        milestonesBani: milestones[i]!,
        outflowBani,
        netBani: inflow - outflowBani,
      };
    }),
    atRiskBani,
    unscheduledMilestonesBani,
    spendingByCategory,
    uncategorizedDebitsBani,
  };
}
