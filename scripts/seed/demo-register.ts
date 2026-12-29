/**
 * Deterministic, fake register for local development and the demo
 * (docs/TESTING.md section 8). Every ref starts with "DEMO-" and the same
 * size always gives the same rows, so a second run imports as "unchanged".
 * No real client data: names, addresses and IDNOs are generated.
 */
import { TEMPLATE } from "../../src/modules/register/engine/import-template";

type SheetKey = keyof typeof TEMPLATE;
type Row = Record<string, string | number>;
export type DemoRegister = Record<SheetKey, Row[]>;

/** Today's volume (about 200 client firms, 600 elevators); `scale` multiplies it. */
export const BASE_CLIENTS = 210;

/** mulberry32: a tiny seeded PRNG, so the data never depends on Math.random. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A check-digit-valid 13-digit IDNO built from the client number (weights 7, 3, 1). */
export function demoIdno(n: number): string {
  const base = `1009600${String(n).padStart(5, "0")}`;
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(base[i]) * [7, 3, 1][i % 3]!;
  return base + String(sum % 10);
}

const STREETS = [
  "str. Dacia",
  "bd. Ștefan cel Mare",
  "str. Alba Iulia",
  "bd. Moscova",
  "str. Ion Creangă",
  "str. Calea Ieșilor",
  "bd. Decebal",
  "str. Mihai Viteazul",
  "str. Independenței",
  "bd. Cuza Vodă",
];
const LOCALITIES = ["Chișinău", "Chișinău", "Chișinău", "Bălți", "Ialoveni", "Orhei"];
const MANUFACTURERS = ["Otis", "Kone", "Schindler", "Liftmash", "Orona"];

/** Rough centres for demo map pins (ADR-071); pins scatter a few km around them. */
const CENTRES: Record<string, { lat: number; lon: number; spread: number }> = {
  Chișinău: { lat: 47.0245, lon: 28.8323, spread: 0.045 },
  Bălți: { lat: 47.7617, lon: 27.9289, spread: 0.02 },
  Ialoveni: { lat: 46.9431, lon: 28.7781, spread: 0.01 },
  Orhei: { lat: 47.3849, lon: 28.8245, spread: 0.012 },
};

/**
 * A made-up pin for most demo buildings, none for about one in seven (so
 * "Find missing pins" has work). Its own PRNG, so the other columns stay as
 * they were before pins existed.
 */
function demoPin(rand: () => number, locality: string): Row {
  const centre = CENTRES[locality]!;
  const lat = centre.lat + (rand() - 0.5) * 2 * centre.spread;
  const lon = centre.lon + (rand() - 0.5) * 2 * centre.spread * 1.4;
  if (rand() < 0.15) return {};
  return { latitude: lat.toFixed(6), longitude: lon.toFixed(6) };
}

const pick = <T>(rand: () => number, list: readonly T[]): T =>
  list[Math.floor(rand() * list.length)]!;

export function demoRegister(scale = 1): DemoRegister {
  if (!Number.isInteger(scale) || scale < 1 || scale > 5) {
    throw new Error("scale must be a whole number from 1 to 5");
  }
  const rand = prng(20261212);
  const pinRand = prng(20261214);
  const rows: DemoRegister = {
    clients: [],
    buildings: [],
    elevators: [],
    contracts: [],
    units: [],
  };
  for (let c = 1; c <= BASE_CLIENTS * scale; c += 1) {
    const ref = `DEMO-C${String(c).padStart(4, "0")}`;
    const commercial = c % 6 === 0;
    const locality = pick(rand, LOCALITIES);
    const street = pick(rand, STREETS);
    rows.clients.push({
      external_ref: ref,
      legal_name: commercial
        ? `Demo Business Center ${c} SRL`
        : `Asociația de Proprietari Demo ${c}`,
      legal_form: commercial ? "SRL" : "AP",
      idno: demoIdno(c),
      legal_address: `${street} ${c}, ${locality}`,
      document_locale: c % 4 === 0 ? "ru" : "ro",
      phone: `+373 22 ${String(100000 + c).slice(-6)}`,
    });
    const buildings = rand() < 0.15 ? 2 : 1;
    const contract = `DEMO/S-${String(c).padStart(4, "0")}`;
    rows.contracts.push({
      number: contract,
      client_ref: ref,
      kind: "servicing",
      signed_on: "2025-12-15",
      valid_from: "2026-01-01",
      payment_terms_days: 15,
    });
    for (let b = 1; b <= buildings; b += 1) {
      const bref = `${ref}-B${b}`;
      rows.buildings.push({
        external_ref: bref,
        client_ref: ref,
        type: commercial ? "commercial" : "residential",
        address_line: `${street} ${c}${b > 1 ? `/${b}` : ""}`,
        locality,
        ...demoPin(pinRand, locality),
      });
      const elevators = 1 + Math.floor(rand() * (commercial ? 5 : 4));
      for (let e = 1; e <= elevators; e += 1) {
        const eref = `${bref}-E${e}`;
        rows.elevators.push({
          external_ref: eref,
          building_ref: bref,
          kind: commercial && e === elevators && e > 1 ? "freight_elevator" : "passenger_elevator",
          entrance: `${e}`,
          manufacturer: pick(rand, MANUFACTURERS),
          serial_no: `SN-${String(c).padStart(4, "0")}${b}${e}`,
          capacity_kg: pick(rand, [320, 400, 630, 1000]),
          stops: 5 + Math.floor(rand() * 12),
        });
        rows.units.push({
          contract_number: contract,
          elevator_ref: eref,
          coverage_from: "2026-01-01",
          monthly_fee: `${900 + 50 * Math.floor(rand() * 15)}.00`,
        });
      }
    }
  }
  return rows;
}

/** The workbook's sheets in template order, ready for `writeWorkbook`. */
export function demoSheets(register: DemoRegister) {
  return (Object.keys(TEMPLATE) as SheetKey[]).map((key) => {
    const header = TEMPLATE[key].columns.map((c) => c.key);
    return {
      name: TEMPLATE[key].sheetName,
      header,
      rows: register[key].map((row) => header.map((h) => row[h] ?? null)),
    };
  });
}
