import { describe, expect, it } from "vitest";

import type { XmlSource } from "../db/efactura";
import { mappingProblems, toEFacturaInvoice, vatAttribute } from "./map";

const source = (over: Partial<XmlSource> = {}): XmlSource => ({
  id: "01930000-0000-7000-8000-000000000001",
  issueDate: "2026-10-31",
  document: {
    supplier: {
      legalName: "SRL Augustelift",
      idno: "1003600012345",
      legalAddress: "Chișinău",
      iban: "MD24AG000225100013104168",
      bankName: "FinComBank",
    },
    client: { legalName: "Client SRL", idno: "1012600054321", legalAddress: "Bălți" },
  },
  lines: [
    {
      lineNo: 1,
      kind: "service_fee",
      description: "Deservire",
      quantity: "1.000",
      unit: "serv.",
      unitPriceBani: 100000n,
      netBani: 100000n,
      vatTreatment: "standard",
      vatRateBp: 2000,
      vatCode: null,
      vatBani: 20000n,
      totalBani: 120000n,
    },
  ],
  ...over,
});

describe("toEFacturaInvoice", () => {
  it("maps the frozen parties and lines", () => {
    const invoice = toEFacturaInvoice(source());
    expect(invoice).toMatchObject({
      externalId: "01930000-0000-7000-8000-000000000001",
      deliveryDate: "2026-10-31",
      supplier: { idno: "1003600012345", account: { iban: "MD24AG000225100013104168" } },
      buyer: { idno: "1012600054321", title: "Client SRL", account: null },
      rows: [{ code: "DT", quantity: "1", tva: "20" }],
    });
    expect(mappingProblems(invoice)).toEqual([]);
  });

  it("codes installation work from a milestone (M8)", () => {
    const base = source();
    const invoice = toEFacturaInvoice(
      source({ lines: base.lines.map((l) => ({ ...l, kind: "project_work" })) }),
    );
    expect(invoice.rows[0]).toMatchObject({ code: "LM" });
  });

  it("names what is missing instead of writing a bad document", () => {
    const invoice = toEFacturaInvoice(
      source({ issueDate: null, document: { client: { legalName: "X", idno: null } } }),
    );
    expect(mappingProblems(invoice)).toEqual([
      "supplier_idno",
      "buyer_idno",
      "delivery_date",
      "supplier_details",
      "buyer_details",
    ]);
  });
});

describe("vatAttribute", () => {
  it.each([
    [{ vatCode: null, vatTreatment: "standard", vatRateBp: 2000 }, "20"],
    [{ vatCode: null, vatTreatment: "reduced", vatRateBp: 800 }, "8"],
    [{ vatCode: null, vatTreatment: "reduced", vatRateBp: 1250 }, "12.5"],
    [{ vatCode: null, vatTreatment: "zero", vatRateBp: 0 }, "0"],
    [{ vatCode: null, vatTreatment: "exempt", vatRateBp: 0 }, "-"],
    [{ vatCode: "SCUTIT", vatTreatment: "exempt", vatRateBp: 0 }, "SCUTIT"],
  ])("%o → %s", (line, expected) => {
    expect(vatAttribute(line)).toBe(expected);
  });
});
