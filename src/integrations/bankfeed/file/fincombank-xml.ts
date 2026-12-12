import { XMLParser } from "fast-xml-parser";

import { isValidIban, normalizeIban } from "@/platform/iban";

/*
 * FinComBank internet-banking statement export, XML (ADR-057). Shape, from
 * the export Max sent on 2026-12-12:
 *   <?xml version="1.0" encoding="windows-1251"?>
 *   <ROWDATA BEGINDATE="dd.mm.yyyy" ENDDATE="dd.mm.yyyy">
 *     <ROW IBAN_A (ours) IBAN_B / CORRACCOUNTNO (counterparty) CORRFISCALCODE
 *          CORRSNAME BIC_B OPERATIONTYPE (0 debit, 1 credit) AMOUNT (bani)
 *          CURRENCYID POSTINGDATE / DOCUMENTDATE (yymmdd) DOCUMENTID (bank
 *          line id) DOCUMENTNO DETAILSOFPAYMENT .../>
 * There are no balances. Pure: bytes in, statement or a refusal out; one bad
 * line refuses the file. The shapes mirror `@/modules/bank` ports (adapters
 * import only platform code).
 */

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 5000;
const PURPOSE_MAX = 1000;
const NAME_MAX = 300;

export interface FincombankTransaction {
  externalId: string;
  documentNumber?: string;
  bookingDate: string;
  direction: "credit" | "debit";
  amountBani: bigint;
  currency: "MDL";
  counterpartyName?: string;
  counterpartyIban?: string;
  counterpartyBic?: string;
  counterpartyIdno?: string;
  purpose?: string;
  /** The row's known attributes as sent (for support), each capped. */
  raw: Record<string, string>;
}

export type FincombankParseResult =
  | {
      ok: true;
      statement: {
        format: "fincombank_xml";
        accountIban: string;
        currency: "MDL";
        from: string;
        to: string;
        openingBani: null;
        closingBani: null;
        transactions: FincombankTransaction[];
        warnings: string[];
      };
    }
  | {
      ok: false;
      error: {
        code:
          | "unsupported_format"
          | "statement_too_large"
          | "statement_empty"
          | "statement_invalid"
          | "statement_mixed_accounts"
          | "statement_duplicate_line";
        row?: number;
        field?: string;
      };
    };

type Refusal = Extract<FincombankParseResult, { ok: false }>;
const refuse = (error: Refusal["error"]): Refusal => ({ ok: false, error });

class BadLine extends Error {
  constructor(readonly field: string) {
    super(field);
  }
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "",
  parseAttributeValue: false,
  parseTagValue: false,
  allowBooleanAttributes: false,
  processEntities: true,
  htmlEntities: false,
  isArray: (name) => name === "ROW",
});

const BOM = [0xef, 0xbb, 0xbf];
/** The bytes without a UTF-8 byte order mark. */
const withoutBom = (bytes: Uint8Array) =>
  BOM.every((b, i) => bytes[i] === b) ? bytes.subarray(3) : bytes;

/** The attributes kept in `raw` (others are dropped), each at most 1,000 characters. */
const RAW_KEYS = [
  "ACCOUNTNO",
  "BIC_A",
  "BIC_B",
  "CORRACCOUNTNO",
  "CORRTREZACCOUNTNO",
  "TRANSACTIONCODE",
  "DOCUMENTNO",
  "CURRENCYID",
  "OPERATIONTYPE",
  "DOCUMENTDATE",
  "AMOUNT",
  "POSTINGDATE",
  "CORRFISCALCODE",
  "CORRSNAME",
  "DETAILSOFPAYMENT",
  "DOCUMENTID",
  "SUMMAEQ",
  "IBAN_A",
  "IBAN_B",
] as const;

/** The declared encoding, read from the ASCII prolog (a BOM means UTF-8). */
function declaredEncoding(bytes: Uint8Array): string | null {
  if (BOM.every((b, i) => bytes[i] === b)) return "utf-8";
  const head = Buffer.from(bytes.subarray(0, 200)).toString("latin1");
  const m = /^\s*<\?xml[^>]*encoding="([^"]+)"/i.exec(head);
  if (!m) return /^\s*<\?xml/i.test(head) ? "utf-8" : null;
  return m[1]!.toLowerCase();
}

const DECODERS: Record<string, string> = {
  "windows-1251": "windows-1251",
  cp1251: "windows-1251",
  "utf-8": "utf-8",
  utf8: "utf-8",
};

function isoDay(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

/** "07.12.2026" */
function periodDay(value: unknown): string | null {
  const m = typeof value === "string" ? /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value) : null;
  return m ? isoDay(Number(m[3]), Number(m[2]), Number(m[1])) : null;
}

/** "261211" (yymmdd, this century) */
function shortDay(value: string | undefined): string | null {
  const m = value ? /^(\d{2})(\d{2})(\d{2})$/.exec(value) : null;
  return m ? isoDay(2000 + Number(m[1]), Number(m[2]), Number(m[3])) : null;
}

const clean = (value: string | undefined, max: number): string | undefined => {
  const v = (value ?? "").replace(/\s+/g, " ").trim();
  return v ? v.slice(0, max) : undefined;
};

function line(row: unknown, period: { from: string; to: string }) {
  // Attributes only: a child element or a non-string value is not this format.
  if (!row || typeof row !== "object" || Array.isArray(row)) throw new BadLine("ROW");
  for (const value of Object.values(row)) if (typeof value !== "string") throw new BadLine("ROW");
  const attrs = row as Record<string, string>;
  const accountIban = normalizeIban(attrs.IBAN_A ?? "");
  if (!isValidIban(accountIban)) throw new BadLine("IBAN_A");
  const direction =
    attrs.OPERATIONTYPE === "1" ? "credit" : attrs.OPERATIONTYPE === "0" ? "debit" : null;
  if (!direction) throw new BadLine("OPERATIONTYPE");
  if (!/^\d{1,15}$/.test(attrs.AMOUNT ?? "") || BigInt(attrs.AMOUNT!) <= 0n) {
    throw new BadLine("AMOUNT");
  }
  if (attrs.CURRENCYID !== "MDL") throw new BadLine("CURRENCYID");
  const bookingDate = shortDay(attrs.POSTINGDATE);
  if (!bookingDate || bookingDate < period.from || bookingDate > period.to) {
    throw new BadLine("POSTINGDATE");
  }
  const externalId = attrs.DOCUMENTID ?? "";
  if (!/^\d{1,20}$/.test(externalId)) throw new BadLine("DOCUMENTID");

  const counterpartyIban = [attrs.IBAN_B, attrs.CORRACCOUNTNO]
    .map((v) => normalizeIban(v ?? ""))
    .find((v) => isValidIban(v));
  const idno = (attrs.CORRFISCALCODE ?? "").trim();
  const bic = (attrs.BIC_B ?? "").trim().toUpperCase();
  const transaction: FincombankTransaction = {
    externalId,
    documentNumber: clean(attrs.DOCUMENTNO, 30),
    bookingDate,
    direction,
    amountBani: BigInt(attrs.AMOUNT!),
    currency: "MDL",
    counterpartyName: clean(attrs.CORRSNAME, NAME_MAX),
    counterpartyIban,
    counterpartyBic: /^[A-Z0-9]{8,11}$/.test(bic) ? bic : undefined,
    counterpartyIdno: /^\d{13}$/.test(idno) ? idno : undefined,
    purpose: clean(attrs.DETAILSOFPAYMENT, PURPOSE_MAX),
    raw: Object.fromEntries(
      RAW_KEYS.filter((k) => typeof attrs[k] === "string").map((k) => [
        k,
        attrs[k]!.slice(0, 1000),
      ]),
    ),
  };
  return { accountIban, transaction };
}

function parse(bytes: Uint8Array): FincombankParseResult {
  if (bytes.byteLength > MAX_BYTES) return refuse({ code: "statement_too_large" });
  const encoding = DECODERS[declaredEncoding(bytes) ?? ""];
  if (!encoding) return refuse({ code: "unsupported_format" });
  let text: string;
  try {
    text = new TextDecoder(encoding, { fatal: encoding === "utf-8" }).decode(withoutBom(bytes));
  } catch {
    return refuse({ code: "unsupported_format" });
  }
  // No DTDs: nothing to expand, nothing external to fetch.
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) return refuse({ code: "unsupported_format" });

  let doc: { ROWDATA?: { BEGINDATE?: unknown; ENDDATE?: unknown; ROW?: Record<string, string>[] } };
  try {
    doc = parser.parse(text, true) as typeof doc;
  } catch {
    return refuse({ code: "unsupported_format" });
  }
  const root = doc.ROWDATA;
  if (!root || typeof root !== "object") return refuse({ code: "unsupported_format" });
  const from = periodDay(root.BEGINDATE);
  if (!from) return refuse({ code: "statement_invalid", field: "BEGINDATE" });
  const to = periodDay(root.ENDDATE);
  if (!to) return refuse({ code: "statement_invalid", field: "ENDDATE" });
  if (from > to) return refuse({ code: "statement_invalid", field: "BEGINDATE" });

  const rows = Array.isArray(root.ROW) ? root.ROW : [];
  if (rows.length === 0) return refuse({ code: "statement_empty" });
  if (rows.length > MAX_ROWS) return refuse({ code: "statement_too_large" });

  let accountIban: string | null = null;
  const seen = new Set<string>();
  const transactions: FincombankTransaction[] = [];
  for (const [index, row] of rows.entries()) {
    const rowNo = index + 1;
    let parsed: ReturnType<typeof line>;
    try {
      parsed = line(row, { from, to });
    } catch (error) {
      if (error instanceof BadLine) {
        return refuse({ code: "statement_invalid", row: rowNo, field: error.field });
      }
      throw error;
    }
    accountIban ??= parsed.accountIban;
    if (parsed.accountIban !== accountIban) {
      return refuse({ code: "statement_mixed_accounts", row: rowNo });
    }
    if (seen.has(parsed.transaction.externalId)) {
      return refuse({ code: "statement_duplicate_line", row: rowNo });
    }
    seen.add(parsed.transaction.externalId);
    transactions.push(parsed.transaction);
  }

  return {
    ok: true,
    statement: {
      format: "fincombank_xml",
      accountIban: accountIban!,
      currency: "MDL",
      from,
      to,
      openingBani: null,
      closingBani: null,
      transactions,
      warnings: [],
    },
  };
}

function detect(bytes: Uint8Array): boolean {
  const head = Buffer.from(withoutBom(bytes).subarray(0, 400)).toString("latin1");
  return /^\s*<\?xml[^>]*\?>\s*<ROWDATA\b/i.test(head);
}

/** The FinComBank XML parser; satisfies the bank module's `StatementFileParser`. */
export const fincombankXml = { format: "fincombank_xml" as const, detect, parse };
