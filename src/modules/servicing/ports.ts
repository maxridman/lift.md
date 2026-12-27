import type { Tx } from "@/platform/db/transaction";

/**
 * Ports servicing needs from modules that depend on it (billing reads
 * servicing's records, so servicing may not import billing). Composition
 * wires the implementations (docs/ARCHITECTURE.md section 4.3).
 */
export interface PeriodLock {
  /** True when the billing month containing `day`, or any later month, is closed (ADR-025). */
  isLockedFrom(tx: Tx, day: string): Promise<boolean>;
  /**
   * For a part whose own month is closed: an earlier month than `currentMonth`
   * whose statement can still take it (a quarterly one, ADR-113), as its first
   * day; null when it bills in the current month. Composition always wires it.
   */
  lateBillingMonth?(
    tx: Tx,
    part: { elevatorId: string; installedOn: string; currentMonth: string },
  ): Promise<string | null>;
}

/**
 * Speech to text for a visit's voice notes (2026-12-14). The same ElevenLabs
 * Scribe adapter as the bot's; composition passes it, tests a fake.
 */
export interface Transcriber {
  readonly provider: string;
  readonly model: string;
  /** Errors are thrown (the job retries; `permanent: true` means never again); empty is `text: ""`. */
  transcribe(audio: {
    bytes: Uint8Array;
    name: string;
    mimeType: string;
  }): Promise<{ text: string; language: string | null; confidence: number | null }>;
}
