/**
 * Streaming XLSX reader (ExcelJS WorkbookReader), for files too large to
 * load at once, such as the 39 MB ASP register. Worker only. Cell values are
 * plain: string, number, boolean, Date (UTC) or null; rich text, formulas and
 * hyperlinks are reduced to their text or result. Rows are 0-based arrays.
 */
import ExcelJS from "exceljs";

export type CellValue = string | number | boolean | Date | null;

export interface SheetRow {
  /** 1-based row number in the sheet, for reports. */
  number: number;
  cells: CellValue[];
}

export interface SheetStream {
  name: string;
  rows: AsyncIterable<SheetRow>;
}

/** Reduces an ExcelJS cell value to a plain value. */
export function plainCell(value: unknown): CellValue {
  if (value === null || value === undefined) return null;
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean" ||
    value instanceof Date
  ) {
    return value;
  }
  if (typeof value === "object") {
    const v = value as Record<string, unknown>;
    if (Array.isArray(v.richText)) {
      return v.richText.map((part) => String((part as { text?: unknown }).text ?? "")).join("");
    }
    if ("result" in v) return plainCell(v.result);
    if (typeof v.text === "string") return v.text;
  }
  return null;
}

export class SpreadsheetLimitError extends Error {
  constructor(readonly limit: "rows" | "columns") {
    super(`spreadsheet exceeds the ${limit} limit`);
  }
}

/**
 * Yields each sheet in file order with its rows. Read a sheet's rows before
 * moving to the next sheet: the file is read once, front to back.
 */
export async function* streamWorkbook(
  path: string,
  limits: { maxRows: number; maxColumns: number },
): AsyncGenerator<SheetStream> {
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(path, {
    sharedStrings: "cache",
    styles: "cache",
    hyperlinks: "ignore",
    worksheets: "emit",
  });
  for await (const sheet of reader) {
    const name = String((sheet as unknown as { name?: unknown }).name ?? "");
    async function* rows(): AsyncGenerator<SheetRow> {
      let count = 0;
      for await (const row of sheet) {
        count += 1;
        if (count > limits.maxRows) throw new SpreadsheetLimitError("rows");
        const raw = (row.values as unknown[]).slice(1);
        if (raw.length > limits.maxColumns) throw new SpreadsheetLimitError("columns");
        yield { number: row.number, cells: Array.from(raw, plainCell) };
      }
    }
    yield { name, rows: rows() };
  }
}

/**
 * Loads a small workbook (an upload of a few MB) in memory and yields it in
 * the same shape as streamWorkbook. Unlike the streaming reader, it doesn't
 * depend on the order of the parts inside the file (files written by
 * ExcelJS or LibreOffice put the sheets before workbook.xml).
 */
export async function* readWorkbook(
  bytes: Uint8Array,
  limits: { maxRows: number; maxColumns: number },
): AsyncGenerator<SheetStream> {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes as unknown as ArrayBuffer);
  for (const sheet of book.worksheets) {
    if (sheet.actualRowCount > limits.maxRows) throw new SpreadsheetLimitError("rows");
    if (sheet.actualColumnCount > limits.maxColumns) throw new SpreadsheetLimitError("columns");
    const collected: SheetRow[] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const raw = (row.values as unknown[]).slice(1);
      collected.push({ number: row.number, cells: Array.from(raw, plainCell) });
    });
    async function* rows(): AsyncGenerator<SheetRow> {
      yield* collected;
    }
    yield { name: sheet.name, rows: rows() };
  }
}

/** Writes a simple workbook: one bold, frozen header row per sheet, then the rows. */
export async function writeWorkbook(
  sheets: readonly { name: string; header: readonly string[]; rows?: readonly CellValue[][] }[],
): Promise<Uint8Array> {
  const book = new ExcelJS.Workbook();
  for (const spec of sheets) {
    const sheet = book.addWorksheet(spec.name, { views: [{ state: "frozen", ySplit: 1 }] });
    sheet.addRow([...spec.header]).font = { bold: true };
    for (const row of spec.rows ?? []) sheet.addRow([...row]);
    sheet.columns.forEach((column, i) => {
      column.width = Math.max(14, (spec.header[i]?.length ?? 0) + 4);
    });
  }
  return new Uint8Array(await book.xlsx.writeBuffer());
}
