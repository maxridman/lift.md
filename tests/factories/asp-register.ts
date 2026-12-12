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
