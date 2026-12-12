import { describe, expect, it } from "vitest";

import { efacturaKey, extractReferences, statementKey } from "./references";

describe("extractReferences", () => {
  it.each([
    ["conform facturii EBO478701672 din 27.11.2026", ["EBO:478701672"]],
    ["conform e-factura Nr.EBO 472403310 din 30-11-2026", ["EBO:472403310"]],
    ["DESERVIREA TEHNICA CONF. F. EBN346798197 DIN 30.10.2026", ["EBN:346798197"]],
    ["factura ebo0001234567 si EBO1234567", ["EBO:1234567"]],
    ["Invoice Nr.EBO654523378, EBO654523379", ["EBO:654523378", "EBO:654523379"]],
    ["PLATA PENTRU DESERVIREA LIFT. F.F DIN 30.11.2026", []],
    ["Comision pentru transferul mijloacelor", []],
    ["plata ebo 472403310", ["EBO:472403310"]],
    ["suma EUR 100000 si Eco 12345", []],
  ])("finds e-Factura numbers in %s", (purpose, efactura) => {
    expect(extractReferences(purpose).efactura).toEqual(efactura);
  });

  it("finds our statement numbers, padded", () => {
    expect(extractReferences("plata SW-2026-00017 si sw 2026 18").statements).toEqual([
      "SW-2026-00017",
      "SW-2026-00018",
    ]);
  });

  it("finds contract numbers and says when there is no invoice number", () => {
    const refs = extractReferences(
      "Plata pentru Servicii conform Contract Nr.456 din 01-08-2010, f/n",
    );
    expect(refs.contracts).toEqual(["456"]);
    expect(refs.noNumber).toBe(true);
    expect(extractReferences("CONTRACT NR 2953 DIN 31.07.26").contracts).toEqual(["2953"]);
    expect(extractReferences("contractului nr. 12/2019").contracts).toEqual(["12/2019"]);
    expect(extractReferences("по договору № a-17 б/н").contracts).toEqual(["A-17"]);
    expect(extractReferences("contractor5 plata").contracts).toEqual([]);
    expect(extractReferences("по договору № 5 б/н").noNumber).toBe(true);
    expect(extractReferences("factura fără număr").noNumber).toBe(true);
    expect(extractReferences("без номера").noNumber).toBe(true);
    expect(extractReferences("f/nX").noNumber).toBe(false);
    expect(extractReferences(undefined)).toEqual({
      efactura: [],
      statements: [],
      contracts: [],
      noNumber: false,
    });
  });

  it("builds the same keys from stored numbers", () => {
    expect(efacturaKey("ebo", "0001234567")).toBe("EBO:1234567");
    expect(statementKey("SW-2026-00017")).toBe("SW-2026-00017");
  });
});
