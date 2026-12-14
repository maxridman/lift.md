import { describe, expect, it } from "vitest";

import { cellText, mapSheetHeader, matchSheet, parseImportRow, TEMPLATE } from "./import-template";

describe("matchSheet", () => {
  it("finds sheets by name, ignoring case, spaces and diacritics", () => {
    expect(matchSheet("Clienți")).toBe("clients");
    expect(matchSheet(" CLADIRI ")).toBe("buildings");
    expect(matchSheet("Ascensoare")).toBe("elevators");
    expect(matchSheet("Contracte")).toBe("contracts");
    expect(matchSheet("Unități")).toBe("units");
    expect(matchSheet("Instrucțiuni")).toBeNull();
  });
});

describe("cellText", () => {
  it("reduces cells to trimmed text, dates to ISO days, numbers without float noise", () => {
    expect(cellText("  Dacia  ")).toBe("Dacia");
    expect(cellText("")).toBeNull();
    expect(cellText(null)).toBeNull();
    expect(cellText(1250.5)).toBe("1250.5");
    expect(cellText(1003600012345)).toBe("1003600012345");
    expect(cellText(new Date(Date.UTC(2026, 0, 31)))).toBe("2026-01-31");
    expect(cellText(true)).toBe("true");
  });
});

describe("mapSheetHeader", () => {
  it("maps known columns in any order and reports missing required ones", () => {
    const ok = mapSheetHeader("clients", ["Legal_Name", "external_ref", "legal_address", "x"]);
    expect(ok.errors).toEqual([]);
    expect(ok.columns.get("external_ref")).toBe(1);
    const bad = mapSheetHeader("clients", ["external_ref"]);
    expect(bad.errors).toEqual([
      { field: "legal_name", code: "column_missing" },
      { field: "legal_address", code: "column_missing" },
    ]);
  });

  it("refuses the same column twice", () => {
    const dup = mapSheetHeader("buildings", [
      "external_ref",
      "client_ref",
      "type",
      "address_line",
      "type",
    ]);
    expect(dup.errors).toEqual([{ field: "type", code: "column_duplicate" }]);
  });
});

describe("parseImportRow", () => {
  it("parses a client row through the register's own schema", () => {
    const row = parseImportRow("clients", {
      external_ref: "C-1",
      legal_name: "Asociația Dacia 23",
      legal_address: "str. Dacia 23",
      idno: "1003 6000 1234 5",
      email: "office@dacia.md",
    });
    expect(row.errors).toEqual([]);
    expect(row.key).toBe("C-1");
    expect(row.value).toMatchObject({
      externalRef: "C-1",
      legalName: "Asociația Dacia 23",
      idno: "1003600012345",
      documentLocale: "ro",
    });
  });

  it("names the column and a stable code for each error", () => {
    const row = parseImportRow("clients", {
      external_ref: "C-2",
      legal_name: "X",
      legal_address: "",
      idno: "12",
      email: "not-an-email",
      document_locale: "de",
    });
    expect(row.value).toBeNull();
    expect(row.errors).toEqual(
      expect.arrayContaining([
        { field: "legal_address", code: "required" },
        { field: "idno", code: "idno" },
        { field: "email", code: "email" },
        { field: "document_locale", code: "invalid" },
      ]),
    );
  });

  it("requires the key column", () => {
    const row = parseImportRow("clients", { legal_name: "X", legal_address: "Y" });
    expect(row.errors).toContainEqual({ field: "external_ref", code: "required" });
  });

  it("accepts Romanian building types and day.month.year dates", () => {
    const b = parseImportRow("buildings", {
      external_ref: "B-1",
      client_ref: "C-1",
      type: "Rezidențial",
      address_line: "str. Dacia 23",
    });
    expect(b.errors).toEqual([]);
    expect(b.value).toMatchObject({ type: "residential", clientRef: "C-1", locality: "Chișinău" });

    const e = parseImportRow("elevators", {
      external_ref: "E-1",
      building_ref: "B-1",
      capacity_kg: "400",
      stops: "9",
      commissioned_on: "15.03.2004",
    });
    expect(e.errors).toEqual([]);
    expect(e.value).toMatchObject({ capacityKg: 400, stops: 9, commissionedOn: "2004-03-15" });

    const bad = parseImportRow("elevators", {
      external_ref: "E-2",
      building_ref: "B-1",
      capacity_kg: "400.5",
      commissioned_on: "31.02.2004",
    });
    expect(bad.errors).toEqual([
      { field: "capacity_kg", code: "integer" },
      { field: "commissioned_on", code: "date" },
    ]);
  });

  it("parses contracts and units, with the fee in lei becoming bani", () => {
    const c = parseImportRow("contracts", {
      number: "S-2026/14",
      client_ref: "C-1",
      signed_on: "2026-01-10",
      valid_from: "2026-01-01",
    });
    expect(c.errors).toEqual([]);
    expect(c.key).toBe("S-2026/14");
    expect(c.value).toMatchObject({
      kind: "servicing",
      validUntil: null,
      paymentTermsDays: 15,
      idleFeePolicy: null,
    });

    const u = parseImportRow("units", {
      contract_number: "S-2026/14",
      elevator_ref: "E-1",
      coverage_from: "2026-01-01",
      monthly_fee: "1 250,50",
    });
    expect(u.errors).toEqual([]);
    expect(u.key).toBe("S-2026/14|E-1");
    expect(u.value).toMatchObject({ monthlyFeeBani: 125050n, feeFromMonth: "2026-01" });

    const bad = parseImportRow("units", {
      contract_number: "S-2026/14",
      elevator_ref: "E-1",
      coverage_from: "2026-02-01",
      coverage_until: "2026-01-31",
      monthly_fee: "-5",
      fee_from_month: "2026-13",
    });
    expect(bad.errors).toEqual(
      expect.arrayContaining([
        { field: "monthly_fee", code: "money" },
        { field: "fee_from_month", code: "month" },
        { field: "coverage_until", code: "until_before_from" },
      ]),
    );
  });

  it("only takes idle policies that need no extra settings", () => {
    const c = parseImportRow("contracts", {
      number: "S-1",
      client_ref: "C-1",
      signed_on: "2026-01-10",
      valid_from: "2026-01-01",
      idle_fee_policy: "fixed_per_idle_day",
    });
    expect(c.errors).toEqual([{ field: "idle_fee_policy", code: "invalid" }]);
  });

  it("reads a map pin from Latitude and Longitude, both or neither, inside Moldova (ADR-071)", () => {
    const base = {
      external_ref: "B-1",
      client_ref: "C-1",
      type: "residential",
      address_line: "x 1",
    };
    const ok = parseImportRow("buildings", { ...base, latitude: "47,0245", longitude: "28.8323" });
    expect(ok.errors).toEqual([]);
    expect(ok.value).toMatchObject({ pin: { lat: 47.0245, lon: 28.8323 } });
    expect(parseImportRow("buildings", base).value).toMatchObject({ pin: null });
    expect(parseImportRow("buildings", { ...base, latitude: "47.02" }).errors).toEqual([
      { field: "longitude", code: "coordinate" },
    ]);
    expect(
      parseImportRow("buildings", { ...base, latitude: "44.43", longitude: "26.10" }).errors,
    ).toEqual([{ field: "latitude", code: "outside_moldova" }]);
    expect(
      parseImportRow("buildings", { ...base, latitude: "47°01'", longitude: "28.8" }).errors,
    ).toEqual([{ field: "latitude", code: "coordinate" }]);
  });

  it("lists every template column once", () => {
    for (const sheet of Object.values(TEMPLATE)) {
      const keys = sheet.columns.map((c) => c.key);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });
});
