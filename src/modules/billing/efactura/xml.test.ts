import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { XMLParser } from "fast-xml-parser";
import { describe, expect, it } from "vitest";

import { buildInvoicesXml, type EFacturaInvoice, invoiceProblems } from "./xml";

const XSD = join(import.meta.dirname, "invoice.xsd");

function hasXmllint(): boolean {
  try {
    execFileSync("xmllint", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/** CI installs libxml2-utils; a laptop without it skips only the schema check. */
const schemaIt = hasXmllint() || process.env.CI ? it : it.skip;

function validate(xml: string): void {
  const dir = mkdtempSync(join(tmpdir(), "efactura-"));
  const file = join(dir, "invoices.xml");
  writeFileSync(file, xml);
  execFileSync("xmllint", ["--noout", "--schema", XSD, file], { stdio: "pipe" });
}

const invoice = (over: Partial<EFacturaInvoice> = {}): EFacturaInvoice => ({
  externalId: "01930000-0000-7000-8000-000000000001",
  deliveryDate: "2026-10-31",
  supplier: {
    idno: "1003600012345",
    title: "SRL „Augustelift”",
    address: "mun. Chișinău, str. Exemplu 1",
    account: { iban: "MD24AG000225100013104168", bankName: "FinComBank" },
  },
  buyer: {
    idno: "1012600054321",
    title: "Asociația „A & B” <Botanica>",
    address: "mun. Chișinău, bd. Dacia 10",
    account: null,
  },
  rows: [
    {
      code: "SW-2026-00001",
      name: "Deservirea tehnică a ascensoarelor, octombrie 2026, act SW-2026-00001",
      unit: "serv.",
      quantity: "1",
      unitPriceBani: 150000n,
      netBani: 150000n,
      tva: "20",
      vatBani: 30000n,
      totalBani: 180000n,
    },
    {
      code: "SW-2026-00002",
      name: "Deservirea tehnică a ascensoarelor, octombrie 2026, act SW-2026-00002",
      unit: "serv.",
      quantity: "1",
      unitPriceBani: 99999n,
      netBani: 99999n,
      tva: "-",
      vatBani: 0n,
      totalBani: 99999n,
    },
  ],
  ...over,
});

describe("e-Factura invoice XML (ADR-054)", () => {
  it("writes the guide's structure with plain decimal amounts", () => {
    const xml = buildInvoicesXml([invoice()]);
    const doc = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "" }).parse(xml);
    const d = doc.Documents.Document;
    expect(d.AdditionalInformation.id).toBe("01930000-0000-7000-8000-000000000001");
    expect(d.SupplierInfo.DeliveryDate).toBe("2026-10-31");
    expect(d.SupplierInfo.Supplier).toMatchObject({
      IDNO: "1003600012345",
      TaxpayerType: "1",
      BankAccount: { Account: "MD24AG000225100013104168", BranchTitle: "FinComBank" },
    });
    expect(d.SupplierInfo.Buyer.BankAccount).toBeUndefined();
    expect(d.SupplierInfo.Merchandises.Row[0]).toMatchObject({
      UnitPriceWithoutTVA: "1500.00",
      TotalPriceWithoutTVA: "1500.00",
      TVA: "20",
      TotalTVA: "300.00",
      TotalPrice: "1800.00",
    });
    expect(d.SupplierInfo.Merchandises.Row[1]).toMatchObject({ TVA: "-", TotalPrice: "999.99" });
  });

  it("escapes names, drops control characters and keeps Romanian letters intact", () => {
    const base = invoice();
    const xml = buildInvoicesXml([
      invoice({ rows: [{ ...base.rows[0]!, name: "Lucrări\u0001 de noapte" }] }),
    ]);
    expect(xml).toContain('Name="Lucrări de noapte"');
    expect(xml).toContain("Asociația „A &amp; B” &lt;Botanica&gt;");
    expect(xml).not.toContain("<Botanica>");
  });

  schemaIt("is valid against the stand-in schema, one invoice or a batch", () => {
    validate(buildInvoicesXml([invoice()]));
    validate(
      buildInvoicesXml([
        invoice(),
        invoice({ externalId: "01930000-0000-7000-8000-000000000002" }),
      ]),
    );
  });

  schemaIt("the schema rejects a document without a buyer IDNO", () => {
    const xml = buildInvoicesXml([invoice()]).replace('IDNO="1012600054321"', 'IDNO=""');
    expect(() => validate(xml)).toThrow();
  });

  it("refuses invoices it can't write, naming the reasons", () => {
    expect(invoiceProblems(invoice())).toEqual([]);
    const bad = invoice({
      buyer: { idno: "", title: "X", address: "Y" },
      rows: [{ ...invoice().rows[0]!, quantity: "0", totalBani: 1n }],
    });
    expect(invoiceProblems(bad)).toEqual(["buyer_idno", "quantity", "amounts"]);
    expect(invoiceProblems(invoice({ rows: [] }))).toEqual(["no_rows"]);
    expect(() => buildInvoicesXml([bad])).toThrow(/buyer_idno/);
    expect(() => buildInvoicesXml([])).toThrow();
  });
});
