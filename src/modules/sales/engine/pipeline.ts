/**
 * The sales pipeline (pure, M6 phase 1, ADR-059). An opportunity sits in one
 * board column. A lead may be only a prospect's name; from Qualified on it
 * needs a client and a building of that client, except Offer: an offer may
 * be drafted for a prospect, and the client is added before approval (CRM
 * revision 2, ADR-082). Won is reached only by an approved offer or a sales
 * contract made by hand; Lost needs a reason and is left only by reopening.
 */
export const OPPORTUNITY_STAGES = [
  "lead",
  "qualified",
  "specification",
  "offer",
  "won",
  "lost",
] as const;
export const OPPORTUNITY_SOURCES = [
  "phone",
  "website",
  "referral",
  "existing_client",
  "tender",
  "other",
] as const;

export type OpportunityStage = (typeof OPPORTUNITY_STAGES)[number];
export type OpportunitySource = (typeof OPPORTUNITY_SOURCES)[number];

/** Columns a person may move an opportunity to by hand. */
export const OPEN_STAGES = ["lead", "qualified", "specification", "offer"] as const;
export type OpenStage = (typeof OPEN_STAGES)[number];

export interface PipelineState {
  stage: OpportunityStage;
  hasClient: boolean;
}

export type MoveRefusal =
  | "stage_changed"
  | "opportunity_closed"
  | "won_by_approval"
  | "lost_needs_reason"
  | "client_required"
  | "spec_required";

/** What a hand move also needs to know: does the client's elevator specification exist? */
export interface MoveState extends PipelineState {
  hasSpec: boolean;
}

export const isOpen = (stage: OpportunityStage): stage is OpenStage =>
  (OPEN_STAGES as readonly string[]).includes(stage);

/** Does this stage need a client and building? (Offer does not: ADR-082.) */
export const needsClient = (stage: OpportunityStage) =>
  stage === "qualified" || stage === "specification" || stage === "won";

/**
 * A move by hand from the column the person saw (`from`) to `to`. A stale
 * board (the opportunity moved meanwhile) is refused rather than guessed.
 * Entering Offer needs at least one client elevator specification block.
 */
export function checkMove(
  state: MoveState,
  from: OpportunityStage,
  to: OpportunityStage,
): { ok: true } | { ok: false; code: MoveRefusal } {
  if (state.stage !== from) return { ok: false, code: "stage_changed" };
  if (!isOpen(state.stage)) return { ok: false, code: "opportunity_closed" };
  if (to === "won") return { ok: false, code: "won_by_approval" };
  if (to === "lost") return { ok: false, code: "lost_needs_reason" };
  if (needsClient(to) && !state.hasClient) return { ok: false, code: "client_required" };
  // An offer is priced from the client's elevator specification (CRM revision 2).
  if (to === "offer" && from !== "offer" && !state.hasSpec) {
    return { ok: false, code: "spec_required" };
  }
  return { ok: true };
}

/** Marking an opportunity lost: from any open column. */
export function checkLose(
  stage: OpportunityStage,
): { ok: true } | { ok: false; code: "opportunity_closed" } {
  return isOpen(stage) ? { ok: true } : { ok: false, code: "opportunity_closed" };
}

/** Reopening a lost opportunity puts it back where its data allows: Qualified with a client, else Lead. */
export function reopenTo(
  state: PipelineState,
): { ok: true; stage: OpenStage } | { ok: false; code: "not_lost" } {
  if (state.stage !== "lost") return { ok: false, code: "not_lost" };
  return { ok: true, stage: state.hasClient ? "qualified" : "lead" };
}

/**
 * Qualifying: a lead gets its client and building and moves to Qualified.
 * An opportunity in Offer without a client (a prospect's offer, ADR-082)
 * gets them too and stays in Offer.
 */
export function checkQualify(
  state: PipelineState,
): { ok: true; stage: OpenStage } | { ok: false; code: "not_a_lead" } {
  if (state.stage === "lead") return { ok: true, stage: "qualified" };
  if (state.stage === "offer" && !state.hasClient) return { ok: true, stage: "offer" };
  return { ok: false, code: "not_a_lead" };
}
