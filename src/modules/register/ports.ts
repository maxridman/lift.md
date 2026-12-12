import type { Tx } from "@/platform/db/transaction";

/**
 * Ports the register needs from modules that depend on it (it may not import
 * them). Composition wires the implementations (docs/ARCHITECTURE.md 4.3).
 */
export interface PeriodLock {
  /**
   * True when the billing month containing `day`, or any later month, is
   * closed (ADR-025): a change from `day` runs forward. Call it inside the
   * transaction that makes the change; the answer holds until it ends.
   */
  isLockedFrom(tx: Tx, day: string): Promise<boolean>;
}
