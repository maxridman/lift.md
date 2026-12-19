/**
 * Won or lost, read from MTender's awards (ADR-095). Pure. The CRM only
 * suggests it; a person with `tenders.bid` confirms it on the participation.
 * A `pending` award is the buyer's proposed winner and counts like `active`;
 * `unsuccessful` and `cancelled` awards are ignored.
 */
import type { TenderAward } from "./process";

export type SuggestedOutcome = "won" | "lost" | "unknown";

const DECIDED = new Set(["active", "pending"]);

export function suggestOutcome(input: {
  awards: readonly TenderAward[];
  ourIdno: string | null;
  /** The lots we bid on; empty means the whole tender. */
  lotIds: readonly string[];
}): SuggestedOutcome {
  if (!input.ourIdno) return "unknown";
  const relevant = input.awards.filter(
    (a) =>
      a.status !== null &&
      DECIDED.has(a.status) &&
      (input.lotIds.length === 0 || a.lotIds.some((id) => input.lotIds.includes(id))),
  );
  if (relevant.length === 0) return "unknown";
  return relevant.some((a) => a.supplierIdno === input.ourIdno) ? "won" : "lost";
}
