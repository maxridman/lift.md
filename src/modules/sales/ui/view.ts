import type { OpportunityStage } from "../engine/pipeline";

/** Plain helpers for the sales pages (server pages can't import constants from "use client" files). */

export type SalesView = "board" | "list";
export type OpportunityTab = "overview" | "offers" | "history";

export const OPPORTUNITY_TABS: readonly OpportunityTab[] = ["overview", "offers", "history"];

/** Whom an opportunity is for: the client's name, else the prospect's. */
export function whoLabel(clientName: string | null | undefined, prospectName: string | null) {
  return clientName ?? prospectName ?? "—";
}

/** Board columns a card may be dropped into by hand (Won and Lost have their own steps). */
export const MOVABLE_TO: ReadonlySet<OpportunityStage> = new Set([
  "lead",
  "qualified",
  "specification",
  "offer",
]);
