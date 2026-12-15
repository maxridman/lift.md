import type { DbExecutor } from "@/platform/db/transaction";

import type { Prepayment } from "./engine/configuration";

/**
 * What projects needs from sales and billing, wired in src/composition
 * (ADR-080): projects may not import either. The prepayment of a project made
 * from a sales contract is its milestones due on signing, and what billing
 * has been paid against their statements.
 */
export interface PrepaymentPolicy {
  /** `null` when the contract has no prepayment to wait for. */
  prepaymentOf(db: DbExecutor, salesContractId: string): Promise<Prepayment | null>;
}

/** A fixed answer, for tests and seeds that make projects without sales contracts. */
export function createFakePrepayment(answer: Prepayment | null = null): PrepaymentPolicy {
  return { prepaymentOf: async () => answer };
}
