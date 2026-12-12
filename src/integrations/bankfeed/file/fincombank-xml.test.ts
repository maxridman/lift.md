import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { ibanCheckDigits } from "@/platform/iban";

import { fincombankXml } from "./fincombank-xml";

const fixture = readFileSync(join(process.cwd(), "tests/fixtures/bank/fincombank-week.xml"));

const OWN = `MD${ibanCheckDigits("MD", "FT000000000000000001")}FT000000000000000001`;
const OTHER = `MD${ibanCheckDigits("MD", "AG000000000000000002")}AG000000000000000002`;

type Attrs = Record<string, string>;
const baseRow: Attrs = {
  BIC_A: "FTMDMD2X853",
  ACCOUNTNO: "000000000000001/498",
  BIC_B: "AGRNMD2X",
  CORRACCOUNTNO: OTHER,
  DOCUMENTNO: "17",
  CURRENCYID: "MDL",
  OPERATIONTYPE: "1",
  DOCUMENTDATE: "261210",
  AMOUNT: "17937660",
  POSTINGDATE: "261211",
  CORRFISCALCODE: "1003600000002",
  CORRSNAME: "  Client   Alfa SRL ",
  DETAILSOFPAYMENT: "Plata  conform e-factura Nr.EBO1234567 din 30-11-2026",
  SNAME: "DEMO LIFT SRL",
  FISCALCODE: "1003600000001",
  DOCUMENTID: "26000001",
  IBAN_A: OWN,
  IBAN_B: OTHER,
};

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
function xml(
  rows: Attrs[],
  period = { from: "07.12.2026", to: "11.12.2026" },
  encoding = "windows-1251",
) {
  const body = rows
    .map(
      (r) =>
        `  <ROW ${Object.entries(r)
          .map(([k, v]) => `${k}="${esc(v)}"`)
          .join(" ")}/>`,
    )
    .join("\n");
  return Buffer.from(
    `<?xml version="1.0" encoding="${encoding}"?>\n<ROWDATA BEGINDATE="${period.from}" ENDDATE="${period.to}">\n${body}\n</ROWDATA>\n`,
    "latin1",
  );
}
const row = (over: Attrs) => ({ ...baseRow, ...over });

describe("FinComBank XML statement parser", () => {
  it("detects its own format only", () => {
    expect(fincombankXml.detect(fixture)).toBe(true);
    expect(fincombankXml.detect(Buffer.from("%PDF-1.5 ..."))).toBe(false);
    expect(fincombankXml.detect(Buffer.from('<?xml version="1.0"?><Documents/>'))).toBe(false);
  });

  it("reads the anonymized week: 88 lines of one account, credits and debits", () => {
    const result = fincombankXml.parse(fixture);
    if (!result.ok) throw new Error(result.error.code);
    const s = result.statement;
    expect(s).toMatchObject({
      format: "fincombank_xml",
      currency: "MDL",
      from: "2026-12-07",
      to: "2026-12-11",
    });
    expect(s.openingBani).toBeNull();
    expect(s.transactions).toHaveLength(88);
    expect(s.transactions.filter((t) => t.direction === "credit")).toHaveLength(67);
    expect(s.transactions.filter((t) => t.direction === "debit")).toHaveLength(21);
    expect(new Set(s.transactions.map((t) => t.externalId)).size).toBe(88);
    for (const t of s.transactions) {
      expect(t.amountBani).toBeGreaterThan(0n);
      expect(t.bookingDate >= s.from && t.bookingDate <= s.to).toBe(true);
    }
    // Bank fees go to the bank's internal account: no IBAN.
    expect(s.transactions.some((t) => t.direction === "debit" && !t.counterpartyIban)).toBe(true);
    expect(s.transactions.filter((t) => t.purpose?.includes("EBO")).length).toBeGreaterThan(20);
  });

  it("maps one line field by field", () => {
    const result = fincombankXml.parse(xml([baseRow]));
    if (!result.ok) throw new Error(result.error.code);
    expect(result.statement.accountIban).toBe(OWN);
    expect(result.statement.transactions[0]).toMatchObject({
      externalId: "26000001",
      documentNumber: "17",
      bookingDate: "2026-12-11",
      direction: "credit",
      amountBani: 17937660n,
      currency: "MDL",
      counterpartyName: "Client Alfa SRL",
      counterpartyIban: OTHER,
      counterpartyBic: "AGRNMD2X",
      counterpartyIdno: "1003600000002",
      purpose: "Plata conform e-factura Nr.EBO1234567 din 30-11-2026",
    });
    expect(result.statement.transactions[0]!.raw).toMatchObject({ DOCUMENTDATE: "261210" });
  });

  it("decodes windows-1251 text", () => {
    const cyr = Buffer.concat([
      Buffer.from(
        '<?xml version="1.0" encoding="windows-1251"?><ROWDATA BEGINDATE="07.12.2026" ENDDATE="11.12.2026"><ROW ',
        "latin1",
      ),
      Buffer.from(
        Object.entries(row({ CORRSNAME: "", DETAILSOFPAYMENT: "" }))
          .filter(([k]) => k !== "CORRSNAME" && k !== "DETAILSOFPAYMENT")
          .map(([k, v]) => `${k}="${v}" `)
          .join(""),
        "latin1",
      ),
      Buffer.from('CORRSNAME="', "latin1"),
      Buffer.from([0xce, 0xce, 0xce, 0x20, 0xc0, 0xeb, 0xfc, 0xf4, 0xe0]), // "ООО Альфа"
      Buffer.from('" DETAILSOFPAYMENT="', "latin1"),
      Buffer.from([0xce, 0xef, 0xeb, 0xe0, 0xf2, 0xe0]), // "Оплата"
      Buffer.from('"/></ROWDATA>', "latin1"),
    ]);
    const result = fincombankXml.parse(cyr);
    if (!result.ok) throw new Error(result.error.code);
    expect(result.statement.transactions[0]).toMatchObject({
      counterpartyName: "ООО Альфа",
      purpose: "Оплата",
    });
  });

  it("drops what is not an IBAN, IDNO or BIC instead of refusing the line", () => {
    const result = fincombankXml.parse(
      xml([
        row({
          OPERATIONTYPE: "0",
          IBAN_B: "",
          CORRACCOUNTNO: "222410300000999/498",
          CORRFISCALCODE: "12345",
          BIC_B: "",
          DETAILSOFPAYMENT: "x".repeat(1500),
        }),
      ]),
    );
    if (!result.ok) throw new Error(result.error.code);
    const t = result.statement.transactions[0]!;
    expect(t.direction).toBe("debit");
    expect(t.counterpartyIban).toBeUndefined();
    expect(t.counterpartyIdno).toBeUndefined();
    expect(t.counterpartyBic).toBeUndefined();
    expect(t.purpose).toHaveLength(1000);
    expect(t.raw).toMatchObject({ CORRACCOUNTNO: "222410300000999/498", CORRFISCALCODE: "12345" });
  });

  it("takes the counterparty IBAN from the account column when IBAN_B is empty", () => {
    const result = fincombankXml.parse(xml([row({ IBAN_B: "" })]));
    if (!result.ok) throw new Error(result.error.code);
    expect(result.statement.transactions[0]!.counterpartyIban).toBe(OTHER);
  });

  it.each([
    ["a zero amount", { AMOUNT: "0" }, "AMOUNT"],
    ["a decimal amount", { AMOUNT: "179376.60" }, "AMOUNT"],
    ["an unknown direction", { OPERATIONTYPE: "2" }, "OPERATIONTYPE"],
    ["another currency", { CURRENCYID: "USD" }, "CURRENCYID"],
    ["an impossible date", { POSTINGDATE: "261332" }, "POSTINGDATE"],
    ["a date outside the period", { POSTINGDATE: "261212" }, "POSTINGDATE"],
    ["no bank line id", { DOCUMENTID: "" }, "DOCUMENTID"],
    ["an invalid own IBAN", { IBAN_A: "MD00FT000000000000000001" }, "IBAN_A"],
  ])("refuses the whole file for %s", (_name, over, field) => {
    const result = fincombankXml.parse(xml([baseRow, row({ DOCUMENTID: "26000002", ...over })]));
    expect(result).toEqual({ ok: false, error: { code: "statement_invalid", row: 2, field } });
  });

  it("refuses two accounts, a repeated line, no lines and a wrong period", () => {
    expect(fincombankXml.parse(xml([baseRow, row({ DOCUMENTID: "2", IBAN_A: OTHER })]))).toEqual({
      ok: false,
      error: { code: "statement_mixed_accounts", row: 2 },
    });
    expect(fincombankXml.parse(xml([baseRow, baseRow]))).toEqual({
      ok: false,
      error: { code: "statement_duplicate_line", row: 2 },
    });
    expect(fincombankXml.parse(xml([]))).toEqual({ ok: false, error: { code: "statement_empty" } });
    expect(fincombankXml.parse(xml([baseRow], { from: "12.12.2026", to: "11.12.2026" }))).toEqual({
      ok: false,
      error: { code: "statement_invalid", field: "BEGINDATE" },
    });
  });

  it("refuses entity declarations, other encodings, other XML and oversized files", () => {
    const doctype = Buffer.from(
      '<?xml version="1.0"?><!DOCTYPE r [<!ENTITY a "aaaa">]><ROWDATA BEGINDATE="07.12.2026" ENDDATE="11.12.2026"></ROWDATA>',
    );
    expect(fincombankXml.parse(doctype)).toEqual({
      ok: false,
      error: { code: "unsupported_format" },
    });
    expect(fincombankXml.parse(xml([baseRow], undefined, "koi8-r"))).toEqual({
      ok: false,
      error: { code: "unsupported_format" },
    });
    expect(fincombankXml.parse(Buffer.from('<?xml version="1.0"?><Other/>'))).toEqual({
      ok: false,
      error: { code: "unsupported_format" },
    });
    expect(fincombankXml.parse(Buffer.from("not xml at all <<"))).toEqual({
      ok: false,
      error: { code: "unsupported_format" },
    });
    const big = Buffer.alloc(5 * 1024 * 1024 + 1, 0x20);
    expect(fincombankXml.parse(big)).toEqual({ ok: false, error: { code: "statement_too_large" } });
  });

  it("accepts UTF-8 too, with or without a byte order mark", () => {
    expect(fincombankXml.parse(xml([baseRow], undefined, "UTF-8")).ok).toBe(true);
    const bom = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      xml([baseRow], undefined, "UTF-8"),
    ]);
    expect(fincombankXml.detect(bom)).toBe(true);
    expect(fincombankXml.parse(bom).ok).toBe(true);
  });

  it("refuses invalid UTF-8 and rows with child elements instead of failing", () => {
    const bad = Buffer.concat([
      xml([baseRow], undefined, "UTF-8").subarray(0, 60),
      Buffer.from([0xff, 0xfe]),
      xml([baseRow], undefined, "UTF-8").subarray(60),
    ]);
    expect(fincombankXml.parse(bad)).toEqual({ ok: false, error: { code: "unsupported_format" } });
    const child = Buffer.from(
      '<?xml version="1.0"?><ROWDATA BEGINDATE="07.12.2026" ENDDATE="11.12.2026"><ROW><IBAN_A><X>1</X></IBAN_A></ROW></ROWDATA>',
    );
    expect(fincombankXml.parse(child)).toEqual({
      ok: false,
      error: { code: "statement_invalid", row: 1, field: "ROW" },
    });
  });

  it("keeps only known attributes in raw, capped", () => {
    const result = fincombankXml.parse(
      xml([row({ EXTRA: "secret", DETAILSOFPAYMENT: "y".repeat(3000) })]),
    );
    if (!result.ok) throw new Error(result.error.code);
    const raw = result.statement.transactions[0]!.raw;
    expect(raw).not.toHaveProperty("EXTRA");
    expect(raw.DETAILSOFPAYMENT).toHaveLength(1000);
  });
});
