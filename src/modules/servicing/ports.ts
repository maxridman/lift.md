import type { Tx } from "@/platform/db/transaction";

/**
 * Ports servicing needs from modules that depend on it (billing reads
 * servicing's records, so servicing may not import billing). Composition
 * wires the implementations (docs/ARCHITECTURE.md section 4.3).
 */
export interface PeriodLock {
  /** True when the billing month containing `day`, or any later month, is closed (ADR-025). */
  isLockedFrom(tx: Tx, day: string): Promise<boolean>;
}
