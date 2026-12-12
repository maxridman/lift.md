import { createHash } from "node:crypto";

import type { NormalizedBankTransaction } from "../ports";

/*
 * De-duplication and statement totals (ADR-057). Pure: no I/O, no clock.
 * A line with the bank's own id is that id (per account); a format without
 * ids falls back to its facts, with the document number keeping two equal
 * payments on one day apart.
 */
const VERSION = "v1";

const normalize = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim().toLowerCase();

export function dedupHash(accountIban: string, tx: NormalizedBankTransaction): string {
  const parts = tx.externalId
    ? [VERSION, accountIban, "id", tx.externalId]
    : [
        VERSION,
        accountIban,
        "facts",
        tx.bookingDate,
        tx.direction,
        tx.amountBani.toString(),
        tx.documentNumber ?? "",
        tx.counterpartyIban ?? "",
        normalize(tx.purpose),
      ];
  return createHash("sha256").update(parts.join("\u001f")).digest("hex");
}

export interface StatementSummary {
  creditCount: number;
  creditTotalBani: bigint;
  debitCount: number;
  debitTotalBani: bigint;
  days: { day: string; creditBani: bigint; debitBani: bigint; count: number }[];
}

/** What the accountant compares with the bank's own totals before committing. */
export function summarizeStatement(
  transactions: readonly NormalizedBankTransaction[],
): StatementSummary {
  const days = new Map<
    string,
    { day: string; creditBani: bigint; debitBani: bigint; count: number }
  >();
  const summary: StatementSummary = {
    creditCount: 0,
    creditTotalBani: 0n,
    debitCount: 0,
    debitTotalBani: 0n,
    days: [],
  };
  for (const tx of transactions) {
    const day = days.get(tx.bookingDate) ?? {
      day: tx.bookingDate,
      creditBani: 0n,
      debitBani: 0n,
      count: 0,
    };
    day.count += 1;
    if (tx.direction === "credit") {
      summary.creditCount += 1;
      summary.creditTotalBani += tx.amountBani;
      day.creditBani += tx.amountBani;
    } else {
      summary.debitCount += 1;
      summary.debitTotalBani += tx.amountBani;
      day.debitBani += tx.amountBani;
    }
    days.set(tx.bookingDate, day);
  }
  summary.days = [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
  return summary;
}
