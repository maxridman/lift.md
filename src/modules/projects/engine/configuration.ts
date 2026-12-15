/**
 * Configuration steps, permits and the prepayment gate (pure; CRM revision 2
 * PR B, ADR-080). Shaft Construction and Installation Design are tracked
 * steps inside Configuration; Installation Design is done only when every
 * permit is approved or cancelled. Leaving Configuration for Ordering needs
 * the sales contract's prepayment paid in full, unless the accountant lets it
 * through with a reason.
 */
export const STEP_KINDS = ["shaft_construction", "installation_design"] as const;
export const STEP_STATUSES = ["not_started", "in_progress", "done"] as const;
export const PERMIT_AUTHORITIES = ["ctsic", "inst", "other"] as const;
/** The board's columns, in order. */
export const PERMIT_COLUMNS = ["to_prepare", "submitted", "approved", "rejected"] as const;
export const PERMIT_STATUSES = [...PERMIT_COLUMNS, "cancelled"] as const;
/** Every new project starts with these permits. */
export const DEFAULT_PERMITS = ["ctsic", "inst"] as const;

export type StepKind = (typeof STEP_KINDS)[number];
export type StepStatus = (typeof STEP_STATUSES)[number];
export type PermitAuthority = (typeof PERMIT_AUTHORITIES)[number];
export type PermitColumn = (typeof PERMIT_COLUMNS)[number];
export type PermitStatus = (typeof PERMIT_STATUSES)[number];

type Verdict<C extends string> = { ok: true } | { ok: false; code: C };

const SETTLED: readonly PermitStatus[] = ["approved", "cancelled"];

/** Installation Design may be marked done. */
export function designDone(permits: readonly { status: PermitStatus }[]): Verdict<"permits_open"> {
  return permits.every((p) => SETTLED.includes(p.status))
    ? { ok: true }
    : { ok: false, code: "permits_open" };
}

/** A permit card moved to another column. Cancelling is a separate step with a reason. */
export function movePermit(
  from: PermitStatus,
  to: PermitColumn,
): Verdict<"permit_cancelled" | "permit_unchanged"> {
  if (from === "cancelled") return { ok: false, code: "permit_cancelled" };
  if (from === to) return { ok: false, code: "permit_unchanged" };
  return { ok: true };
}

export interface Prepayment {
  /** The prepayment milestones' total. */
  requiredBani: bigint;
  /** What is paid against them. */
  paidBani: bigint;
}

/** Leaving Configuration: `null` means the project has no prepayment to wait for. */
export function prepaymentGate(
  prepayment: Prepayment | null,
  override: { mayOverride?: boolean; reason?: string | null },
):
  | { ok: true; overridden: boolean }
  | { ok: false; code: "prepayment_unpaid" | "prepayment_override_forbidden" } {
  if (!prepayment || prepayment.paidBani >= prepayment.requiredBani) {
    return { ok: true, overridden: false };
  }
  if (!override.reason) return { ok: false, code: "prepayment_unpaid" };
  if (!override.mayOverride) return { ok: false, code: "prepayment_override_forbidden" };
  return { ok: true, overridden: true };
}
