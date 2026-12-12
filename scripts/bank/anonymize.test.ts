import { describe, expect, it } from "vitest";

import { isValidIban } from "@/platform/iban";
import { checkIdno } from "@/platform/idno";

import { anonymizeFincombankXml, seededRng } from "./anonymize";

const REAL_IBAN = "MD24AG000225100013104168";
const real = `<?xml version="1.0" encoding="windows-1251"?>
<ROWDATA BEGINDATE="07.12.2026" ENDDATE="11.12.2026">
  <ROW IBAN_A="MD36FT000000000000000001" IBAN_B="${REAL_IBAN}" CORRACCOUNTNO="${REAL_IBAN}" ACCOUNTNO="222410300000152/498" CORRFISCALCODE="1003600012345" CORRSNAME="Vasilescu Ion Imobil SRL" FISCALCODE="1003600000001" SNAME="AUGUSTELIFT SRL" OPERATIONTYPE="1" AMOUNT="17937660" SUMMAEQ="17937660" DOCUMENTID="26123456" DOCUMENTNO="6964" POSTINGDATE="261211" DETAILSOFPAYMENT="Plata Vasilescu conform facturii EBO1234567 din 30.11.2026 cod 99887766" BIC_A="FTMDMD2XREAL"/>
  <ROW IBAN_A="MD36FT000000000000000001" IBAN_B="${REAL_IBAN}" CORRACCOUNTNO="${REAL_IBAN}" ACCOUNTNO="222410300000152/498" CORRFISCALCODE="1003600012345" CORRSNAME="Vasilescu Ion Imobil SRL" FISCALCODE="1003600000001" SNAME="AUGUSTELIFT SRL" OPERATIONTYPE="0" AMOUNT="100200" SUMMAEQ="100200" DOCUMENTID="26123457" DOCUMENTNO="6965" POSTINGDATE="261211" DETAILSOFPAYMENT="Comision"/>
</ROWDATA>`;

describe("anonymizeFincombankXml", () => {
  const out = anonymizeFincombankXml(real, seededRng(7));

  it("keeps no real identifier, name word or long number", () => {
    for (const value of [
      REAL_IBAN,
      "1003600012345",
      "Vasilescu",
      "Imobil",
      "26123456",
      "17937660",
      "99887766",
      "AUGUSTELIFT",
    ]) {
      expect(out.toUpperCase()).not.toContain(value.toUpperCase());
    }
  });

  it("keeps the shape: valid fake IBANs and IDNOs, same fake for the same real value, common words, dates and series", () => {
    const ibans = [...out.matchAll(/IBAN_B="([^"]+)"/g)].map((m) => m[1]!);
    expect(new Set(ibans).size).toBe(1);
    expect(isValidIban(ibans[0]!)).toBe(true);
    expect(ibans[0]!.slice(4, 6)).toBe("AG");
    const idno = /CORRFISCALCODE="(\d+)"/.exec(out)![1]!;
    expect(checkIdno(idno)).toBe("ok");
    expect(out).toMatch(
      /DETAILSOFPAYMENT="Plata x conform facturii EBO\d{7} din \d{2}\.11\.2026 cod \d{8}"/,
    );
    expect(out).toContain('CORRSNAME="CONTRAGENT 01 SRL"');
    const amounts = [...out.matchAll(/ AMOUNT="(\d+)" SUMMAEQ="(\d+)"/g)];
    expect(amounts.every((m) => m[1] === m[2] && m[1]!.length >= 6)).toBe(true);
  });

  it("replaces our BIC, writes ASCII only and refuses unknown attributes with a value", () => {
    expect(out).toContain('BIC_A="FTMDMD2X"');
    expect(out).not.toContain("REAL");
    expect(
      /[^\x09\x0a\x20-\x7e]/.test(
        anonymizeFincombankXml(real.replace("Comision", "Комиссия «банк»"), seededRng(7)),
      ),
    ).toBe(false);
    expect(() =>
      anonymizeFincombankXml(
        real.replace('DOCUMENTNO="6965"', 'DOCUMENTNO="6965" NEWFIELD="Ion"'),
        seededRng(7),
      ),
    ).toThrow(/unknown attribute NEWFIELD/);
  });

  it("is deterministic for a seed", () => {
    expect(anonymizeFincombankXml(real, seededRng(7))).toBe(out);
  });
});
