import { writeFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";

import ExcelJS from "exceljs";

import { COMPANY_HEADERS } from "../../src/modules/companydir/engine/parse";

/**
 * Test-only builder for files shaped like the ASP company register (sheet
 * `Company` with a title row and a header row, then the two lookup sheets).
 * Synthetic data only; the real file is never committed (plan, step 8).
 */
export type AspRow = Partial<Record<(typeof COMPANY_HEADERS)[number], unknown>>;

export const AUGUSTELIFT: AspRow = {
  "IDNO/ Cod fiscal": 1003600044662,
  "Data înregistrării": new Date(Date.UTC(2010, 2, 15)),
  "Denumirea completă": 'Societatea cu Răspundere Limitată "AUGUSTELIFT"',
  "Forma org./jurid.": "Societate cu răspundere limitată",
  Adresa: "mun. Chişinău, str. Test 1",
  "Codul unităţii administrativ-teritoriale (CUATM)": "0100",
  "Lista conducătorilor (cu indicarea rolurilor)": "ZAVTUR ALEXEI [Administrator]",
  "Lista fondatorilor (cu indicarea cotei părţi în capitalul social %)":
    "CARA VIORICA (50,00%), ZAVTUR ALEXEI (50,00%)",
  "Genuri de activitate nelicentiate": "4329, 3312",
  "Genuri de activitate licentiate": "12",
};

/** A valid-looking synthetic company n (IDNO check digit computed). */
export function syntheticCompany(n: number, overrides: AspRow = {}): AspRow {
  const body = `10036${String(n).padStart(7, "0")}`;
  const weights = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(body[i]) * weights[i % 3]!;
  return {
    "IDNO/ Cod fiscal": `${body}${sum % 10}`,
    "Data înregistrării": "01.02.2015",
    "Denumirea completă": `Societatea cu Răspundere Limitată "TEST COMPANIA ${n}"`,
    Adresa: `mun. Chişinău, str. Exemplu ${n}`,
    "Codul unităţii administrativ-teritoriale (CUATM)": "0100",
    "Lista conducătorilor (cu indicarea rolurilor)": `POPESCU ION ${n} [Administrator]`,
    "Lista fondatorilor (cu indicarea cotei părţi în capitalul social %)": `POPESCU ION ${n} (100,00%)`,
    ...overrides,
  };
}

export async function writeAspWorkbook(
  path: string,
  options: {
    snapshotDate?: string; // dd.mm.yyyy
    rows: readonly AspRow[];
    headers?: readonly string[];
    sheets?: readonly string[];
  },
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const headers = options.headers ?? COMPANY_HEADERS;
  const sheets = options.sheets ?? [
    "Company",
    "Clasificare nelicenţiate",
    "Clasificare licenţiate",
  ];
  for (const sheetName of sheets) {
    const ws = wb.addWorksheet(sheetName);
    if (sheetName === "Company") {
      ws.addRow([
        `Lista persoanelor juridice, starea pînă la ${options.snapshotDate ?? "07.12.2026"}`,
      ]);
      ws.addRow([...headers]);
      for (const row of options.rows) {
        ws.addRow(headers.map((h) => (row as Record<string, unknown>)[h] ?? null));
      }
    } else if (sheetName.startsWith("Clasificare nelic")) {
      ws.addRow(["ID", "Denumire", "Cod CAEM", "Versiunea CAEM\n(1 - CAEM; 2 - CAEM rev.2)"]);
      ws.addRow([1, "Alte lucrări de instalaţii pentru construcţii", "4329", 2]);
      ws.addRow([2, "Repararea maşinilor", "3312", 2]);
      ws.addRow([3, "Repararea maşinilor (CAEM 1)", "3312", 1]);
    } else {
      ws.addRow(["ID", "Denumire"]);
      ws.addRow(["12", "Activitate licenţiată de test"]);
    }
  }
  await wb.xlsx.writeFile(path);
}

/**
 * A zip bomb named like the register: one entry of `megabytes` MB of zeros,
 * deflated about 1,000 to 1. The import must refuse it from its central
 * directory, before ExcelJS inflates anything.
 */
export function writeZipBomb(path: string, megabytes = 20): void {
  const data = Buffer.alloc(megabytes * 1024 * 1024);
  const body = deflateRawSync(data);
  const name = Buffer.from("xl/sharedStrings.xml");
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(body.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(body.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + name.length, 12);
  end.writeUInt32LE(30 + name.length + body.length, 16);
  writeFileSync(path, Buffer.concat([local, name, body, central, name, end]));
}

/*
 * Synthetic register names for the search benchmark (plan step 5): person
 * names (sole traders and farms), brand names made of common business words
 * and invented syllables, and some Cyrillic names, in roughly the mix of the
 * real register. Deterministic for a seed; synthetic only.
 */
const SURNAMES = (
  "popescu rusu ciobanu ceban munteanu lungu cojocaru rotari moraru turcanu sirbu bivol " +
  "gututui guzun cazacu botnari melnic croitoru ursu railean bodiu tabac postolachi " +
  "chiriac roman cretu negru vasilache gaina lupu mihai olaru pascal sandu stratan tudor " +
  "zavtur cara bejenari grosu harea iordache jardan leahu manole nistor oprea plamadeala"
).split(" ");
const GIVEN = (
  "ion maria alexei elena vasile ana sergiu natalia andrei olga victor tatiana igor " +
  "valentina nicolae svetlana mihail irina dumitru galina vladimir lilia petru viorica"
).split(" ");
const WORDS = (
  "grup com trans service construct agro auto lux prim nord sud est vest max plus impex " +
  "tehno media consult invest lift euro mold nova star art design prod expert pro capital " +
  "logistic market food farm vin energ gaz electro medical dent pharm studio clean secur " +
  "travel tur imob build metal plast lemn mobila textil print soft data net tel"
).split(" ");
const SYLLABLES = (
  "a al an ar au be ca ce co cri da de di do el en es fa fe gu ia il in io ka la le li lo " +
  "lu ma me mi mo na ne ni no or pa pe pi po ra re ri ro sa se si so ta te ti to tra un va ve vi zo"
).split(" ");
const LEGAL = [
  'Societatea cu Răspundere Limitată "%"',
  "SRL %",
  "% S.R.L.",
  'Întreprinderea Individuală "%"',
  "Gospodăria Ţărănească %",
  'Societatea pe Acţiuni "%"',
];
const CYRILLIC = "абвгдежзиклмнопрстуфхцчшя";

/** A small deterministic PRNG (mulberry32). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(rand: () => number, list: readonly T[]): T =>
  list[Math.floor(rand() * list.length)]!;

function inventedWord(rand: () => number): string {
  let word = "";
  const n = 2 + Math.floor(rand() * 3);
  for (let i = 0; i < n; i += 1) word += pick(rand, SYLLABLES);
  return word;
}

/** One synthetic full company name, as the register writes it. */
export function syntheticRegisterName(rand: () => number): string {
  const kind = rand();
  let core: string;
  if (kind < 0.3) {
    core = `${pick(rand, SURNAMES)} ${pick(rand, GIVEN)}`.toUpperCase();
  } else if (kind < 0.92) {
    const parts = [rand() < 0.6 ? inventedWord(rand) : pick(rand, WORDS)];
    const extra = Math.floor(rand() * 3);
    for (let i = 0; i < extra; i += 1)
      parts.push(rand() < 0.7 ? pick(rand, WORDS) : inventedWord(rand));
    core = parts.join(rand() < 0.3 ? "-" : " ").toUpperCase();
  } else {
    let word = "";
    const n = 5 + Math.floor(rand() * 6);
    for (let i = 0; i < n; i += 1) word += pick(rand, [...CYRILLIC]);
    return `ООО "${word.toUpperCase()}"`;
  }
  return pick(rand, LEGAL).replace("%", core);
}
