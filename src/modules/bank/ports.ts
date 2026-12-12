/**
 * Ports of the bank module (docs/ARCHITECTURE.md section 7.2, ADR-010,
 * ADR-057). Statement files are read by a `StatementFileParser` (the
 * FinComBank XML export first). An API feed (Salt Edge / Berlin Group,
 * optional) would implement `BankFeed`.
 */

/** A booked line as every adapter delivers it; money in bani. */
export interface NormalizedBankTransaction {
  /** The bank's own id of the line (XML DOCUMENTID, API transactionId); the dedup key when present. */
  externalId?: string;
  /** The payment order's number as the bank shows it (DOCUMENTNO). */
  documentNumber?: string;
  bookingDate: string;
  /** When the bank booked it, if the format says. */
  bookedAt?: Date;
  valueDate?: string;
  direction: "credit" | "debit";
  amountBani: bigint;
  currency: "MDL";
  counterpartyName?: string;
  counterpartyIban?: string;
  counterpartyBic?: string;
  counterpartyIdno?: string;
  purpose?: string;
  /** What the adapter read, for support; never shown raw to other modules. */
  raw: Record<string, unknown>;
}

export type StatementFormat = "fincombank_xml" | "1c_exchange" | "mt940";

/**
 * A parsed statement file. Formats without balances (the FinComBank XML
 * export) leave opening and closing empty; the import then shows totals per
 * day and direction for the accountant to compare with the bank.
 */
export interface ParsedStatement {
  format: StatementFormat;
  accountIban: string;
  currency: "MDL";
  from: string;
  to: string;
  openingBani: bigint | null;
  closingBani: bigint | null;
  transactions: NormalizedBankTransaction[];
  warnings: string[];
}

/** Why a file was refused; `row` (1-based) and `field` point at the first bad line. */
export interface StatementFileError {
  code:
    | "unsupported_format"
    | "statement_too_large"
    | "statement_empty"
    | "statement_invalid"
    | "statement_mixed_accounts"
    | "statement_duplicate_line";
  row?: number;
  field?: string;
}

export type StatementParseResult =
  { ok: true; statement: ParsedStatement } | { ok: false; error: StatementFileError };

/** Reads one statement file format; pure, no I/O. One bad line refuses the whole file. */
export interface StatementFileParser {
  format: StatementFormat;
  detect(bytes: Uint8Array): boolean;
  parse(bytes: Uint8Array): StatementParseResult;
}

/** Optional API feed (phase 9, ADR-010). */
export interface BankFeed {
  fetchTransactions(input: {
    accountIban: string;
    from: string;
    to: string;
  }): Promise<NormalizedBankTransaction[]>;
}
