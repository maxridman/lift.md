/**
 * Payment milestones of a sales contract (pure, M6 phase 4, ADR-059). The
 * administration manager sets them at approval: each is due on signing, when
 * a project stage completes, or on a date; together they come to the
 * contract's total exactly.
 */
export const DUE_KINDS = ["signing", "stage", "date"] as const;
export type DueKind = (typeof DUE_KINDS)[number];
export const DUE_STAGES = ["configuration", "ordering", "procurement", "installation"] as const;
export type DueStage = (typeof DUE_STAGES)[number];

export interface MilestoneInput {
  label: string;
  amountBani: bigint;
  dueKind: DueKind;
  dueStage?: DueStage | null;
  dueOn?: string | null;
}

export type MilestoneRefusal =
  "milestones_required" | "milestone_amount" | "milestone_due" | "milestones_total";

/** Checks a plan against the contract total; returns the first problem found. */
export function checkMilestones(
  milestones: readonly MilestoneInput[],
  totalBani: bigint,
): { ok: true } | { ok: false; code: MilestoneRefusal; index?: number } {
  if (milestones.length === 0) return { ok: false, code: "milestones_required" };
  let sum = 0n;
  for (const [index, m] of milestones.entries()) {
    if (m.amountBani <= 0n) return { ok: false, code: "milestone_amount", index };
    const due =
      (m.dueKind === "signing" && !m.dueStage && !m.dueOn) ||
      (m.dueKind === "stage" && !!m.dueStage && !m.dueOn) ||
      (m.dueKind === "date" && !!m.dueOn && !m.dueStage);
    if (!due) return { ok: false, code: "milestone_due", index };
    sum += m.amountBani;
  }
  return sum === totalBani ? { ok: true } : { ok: false, code: "milestones_total" };
}

/**
 * Splits a total by whole percentages (summing to 100) into amounts; the
 * rounding remainder goes to the last share, so the parts always add up.
 */
export function splitByPercent(totalBani: bigint, percents: readonly number[]): bigint[] {
  if (totalBani < 0n) throw new RangeError("negative total");
  if (percents.length === 0 || percents.some((p) => !Number.isInteger(p) || p <= 0)) {
    throw new RangeError("bad percentages");
  }
  if (percents.reduce((a, b) => a + b, 0) !== 100)
    throw new RangeError("percentages must sum to 100");
  const parts = percents.map((p) => (totalBani * BigInt(p)) / 100n);
  const rest = totalBani - parts.reduce((a, b) => a + b, 0n);
  parts[parts.length - 1]! += rest;
  return parts;
}
