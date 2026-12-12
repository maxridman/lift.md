import ExcelJS from "exceljs";

import { TEMPLATE } from "../../src/modules/register/engine/import-template";

/** Test-only builders for register import files (docs/TESTING.md section 8). */
export type SheetRows = Partial<
  Record<keyof typeof TEMPLATE, Record<string, string | number | Date>[]>
>;

export async function importWorkbook(sheets: SheetRows): Promise<Uint8Array> {
  const book = new ExcelJS.Workbook();
  for (const [key, rows] of Object.entries(sheets) as [
    keyof typeof TEMPLATE,
    SheetRows["clients"],
  ][]) {
    const columns = TEMPLATE[key].columns.map((c) => c.key);
    const sheet = book.addWorksheet(TEMPLATE[key].sheetName);
    sheet.addRow(columns);
    for (const row of rows ?? []) sheet.addRow(columns.map((c) => row[c] ?? null));
  }
  return new Uint8Array(await book.xlsx.writeBuffer());
}

let seq = 0;
/** A check-digit-valid 13-digit IDNO. */
export function testIdno(): string {
  seq += 1;
  // Wide randomness: e2e databases keep clients from earlier runs.
  const base = String(
    200_000_000_000 + ((seq * 7919 + Math.floor(Math.random() * 1e11)) % 100_000_000_000),
  ).slice(-12);
  const weights = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(base[i]) * weights[i % 3]!;
  return base + String(sum % 10);
}

/**
 * A register of `clients` clients, each with one building, `perClient`
 * elevators and one servicing contract covering them at 1 250 lei a month.
 * `tag` keeps refs unique across tests sharing a database.
 */
export function registerFixture(tag: string, clients: number, perClient: number): SheetRows {
  const rows: Required<SheetRows> = {
    clients: [],
    buildings: [],
    elevators: [],
    contracts: [],
    units: [],
  };
  for (let c = 1; c <= clients; c += 1) {
    const ref = `${tag}-C${c}`;
    rows.clients.push({
      external_ref: ref,
      legal_name: `Asociația ${tag} ${c}`,
      legal_address: `str. Dacia ${c}, Chișinău`,
      idno: testIdno(),
      document_locale: "ro",
    });
    rows.buildings.push({
      external_ref: `${ref}-B1`,
      client_ref: ref,
      type: c % 5 === 0 ? "commercial" : "residential",
      address_line: `str. Dacia ${c}`,
    });
    rows.contracts.push({
      number: `${tag}/S-${c}`,
      client_ref: ref,
      signed_on: "2026-01-10",
      valid_from: "2026-01-01",
    });
    for (let e = 1; e <= perClient; e += 1) {
      const eref = `${ref}-E${e}`;
      rows.elevators.push({
        external_ref: eref,
        building_ref: `${ref}-B1`,
        entrance: `scara ${e}`,
        capacity_kg: 400,
        stops: 9,
      });
      rows.units.push({
        contract_number: `${tag}/S-${c}`,
        elevator_ref: eref,
        coverage_from: "2026-01-01",
        monthly_fee: "1250.00",
      });
    }
  }
  return rows;
}
