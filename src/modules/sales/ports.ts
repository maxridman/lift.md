import type { DbExecutor, Tx } from "@/platform/db/transaction";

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
  /** The rule's legal wording, printed on an exempt offer. */
  legalBasis(db: DbExecutor, ruleId: string): Promise<string | null>;
}

/** The company's own details printed on offers (billing's company profile). */
export interface SupplierDetails {
  supplier(db: DbExecutor): Promise<{
    legalName: string;
    idno: string;
    vatCode: string | null;
    officeAddress: string;
    legalAddress: string;
    phone: string | null;
    email: string | null;
    website: string | null;
    iban: string | null;
    bankName: string | null;
    signerName: string;
  } | null>;
}
