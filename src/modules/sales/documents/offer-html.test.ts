import { describe, expect, it } from "vitest";

import { type OfferDocument, offerHtml } from "./offer-html";

const base: OfferDocument = {
  locale: "ro",
  number: "OF-0007",
  version: 2,
  issueDate: "2026-12-13",
  validUntil: "2027-01-12",
  supplier: {
    legalName: "SRL „Test Lift”",
    idno: "1003600000001",
    vatCode: "0300001",
    officeAddress: "mun. Chișinău, str. Test 1",
    legalAddress: "mun. Chișinău, str. Test 2",
    phone: null,
    email: "office@example.test",
    website: null,
    iban: "MD00AG000000000000000000",
    bankName: "Test Bank",
    signerName: "Test S.",
  },
  client: { legalName: "Client <b>SRL</b>" },
  site: "str. Oferte 1, Chișinău",
  title: "Elevator install",
  lines: [
    {
      description: "Guide rail",
      quantity: "2.500",
      unit: "m",
      unitPriceBani: 33_333n,
      netBani: 83_333n,
      vatBani: 16_667n,
    },
  ],
  netBani: 83_333n,
  vatBani: 16_667n,
  grossBani: 100_000n,
  vatRateBp: 2000,
  exemptionText: null,
  notes: null,
};

describe("offerHtml", () => {
  it("prints the number with its version, totals with VAT and escapes client text", () => {
    const html = offerHtml(base);
    expect(html).toContain("OFERTĂ COMERCIALĂ");
    expect(html).toContain("Nr. OF-0007 (versiunea 2)");
    expect(html).toContain("Client &lt;b&gt;SRL&lt;/b&gt;");
    expect(html).not.toContain("<b>SRL</b>");
    expect(html).toContain("2,5");
    expect(html).toContain("833,33");
    expect(html).toContain("TVA 20");
    expect(html).toMatch(/1\s000,00/);
    expect(html).toContain("12.01.2027");
  });

  it("prints the exemption wording in Russian for an exempt offer", () => {
    const html = offerHtml({
      ...base,
      locale: "ru",
      version: 1,
      vatRateBp: null,
      vatBani: 0n,
      grossBani: 83_333n,
      exemptionText: "Fără TVA (conform p.16 art.103 din CF RM)",
      lines: [{ ...base.lines[0]!, vatBani: 0n }],
      notes: "Срок монтажа 8 недель",
    });
    expect(html).toContain("КОММЕРЧЕСКОЕ ПРЕДЛОЖЕНИЕ");
    expect(html).toContain("№ OF-0007<");
    expect(html).toContain("Fără TVA (conform p.16 art.103 din CF RM)");
    expect(html).toContain("Срок монтажа 8 недель");
    expect(html).not.toContain("НДС 20");
  });
});
