import type { Tx } from "@/platform/db/transaction";

import type { VatTreatment } from "./engine/offer";

/**
 * What sales needs from billing, wired in src/composition (ADR-059): billing
 * will read sales in M8, so sales may not import billing.
 */
export interface VatPolicy {
  /** The installation-work VAT rule for a building type on a day, if one is set. */
  projectWorkRule(
    tx: Tx,
    buildingType: "residential" | "commercial",
    day: string,
  ): Promise<{ id: string; treatment: VatTreatment; rateBp: number } | undefined>;
}
