/**
 * Streaming XLSX reader (ExcelJS WorkbookReader), for files too large to
 * load at once, such as the 39 MB ASP register. Worker only. Cell values are
 * plain: string, number, boolean, Date (UTC) or null; rich text, formulas and
 * hyperlinks are reduced to their text or result. Rows are 0-based arrays.
 */
import { readFile, stat } from "node:fs/promises";

import ExcelJS from "exceljs";

import { checkZipFile, STREAM_ZIP_LIMITS, type ZipCheck, type ZipFileLimits } from "./archive";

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
  constructor(readonly limit: "rows" | "columns" | "sheets" | "cell") {
    super(`spreadsheet exceeds the ${limit} limit`);
  }
}

/** The file's zip structure failed the pre-scan (checkZipFile): nothing was parsed. */
export class SpreadsheetZipError extends Error {
  constructor(readonly reason: Exclude<ZipCheck, { ok: true }>["reason"]) {
    super(`spreadsheet zip refused: ${reason}`);
  }
}

export interface StreamLimits {
  maxRows: number;
  maxColumns: number;
  /** Default 50. */
  maxSheets?: number;
  /** Longest text in one cell; default 32,767 (Excel's own cell limit). */
  maxCellChars?: number;
  /** The zip pre-scan; default STREAM_ZIP_LIMITS. */
  zip?: ZipFileLimits;
  /** Files up to this size are read whole, not streamed; default STREAM_IN_MEMORY_MAX_BYTES. */
  inMemoryMaxBytes?: number;
}

const DEFAULT_MAX_SHEETS = 50;
const DEFAULT_MAX_CELL_CHARS = 32_767;

/**
 * Yields each sheet in file order with its rows. Read a sheet's rows before
 * moving to the next sheet: the file is read once, front to back.
 */
export async function* streamWorkbook(
  path: string,
  limits: StreamLimits,
): AsyncGenerator<SheetStream> {
  // Read the zip's central directory first: a small file can inflate to gigabytes.
  const zip = await checkZipFile(path, limits.zip ?? STREAM_ZIP_LIMITS);
  if (!zip.ok) throw new SpreadsheetZipError(zip.reason);
  // A small file is read whole: ExcelJS's streaming reader can lose the
  // workbook part of a small ExcelJS-written file on every read (CI,
  // 2026-12-13, a 10 KB uploaded register file). The zip is checked above.
  if ((await stat(path)).size <= (limits.inMemoryMaxBytes ?? STREAM_IN_MEMORY_MAX_BYTES)) {
    yield* withCellLimit(
      readWorkbook(await readFile(path), limits),
      limits.maxCellChars ?? DEFAULT_MAX_CELL_CHARS,
      limits.maxSheets ?? DEFAULT_MAX_SHEETS,
    );
    return;
  }
  yield* retryBeforeFirstSheet(() => readSheets(path, limits), isLostWorkbookPart);
}

/** Files up to this size are read in memory by streamWorkbook. */
export const STREAM_IN_MEMORY_MAX_BYTES = 2 * 1024 * 1024;

async function* withCellLimit(
  sheets: AsyncIterable<SheetStream>,
  maxCellChars: number,
  maxSheets: number,
): AsyncGenerator<SheetStream> {
  let count = 0;
  for await (const sheet of sheets) {
    count += 1;
    if (count > maxSheets) throw new SpreadsheetLimitError("sheets");
    async function* rows(): AsyncGenerator<SheetRow> {
      for await (const row of sheet.rows) {
        for (const cell of row.cells) {
          if (typeof cell === "string" && cell.length > maxCellChars)
            throw new SpreadsheetLimitError("cell");
        }
        yield row;
      }
    }
    yield { name: sheet.name, rows: rows() };
  }
}

/**
 * ExcelJS 4.4's streaming reader now and then misses xl/workbook.xml when it
 * is the zip's last entry (as ExcelJS writes it), and then fails on the
 * first sheet with "Cannot read properties of undefined (reading 'sheets')":
 * about 1 read in 75 of the same file. Nothing has been yielded by then.
 */
export function isLostWorkbookPart(error: unknown): boolean {
  return error instanceof TypeError && /reading 'sheets'/.test(error.message);
}

/**
 * Reads again, from the start, when `read` fails with a `retryable` error
 * before yielding anything (at most `attempts` reads). After the first sheet
 * every error is passed on, since the caller has already used part of it.
 */
export async function* retryBeforeFirstSheet<T>(
  read: () => AsyncIterable<T>,
  retryable: (error: unknown) => boolean,
  attempts = 3,
): AsyncGenerator<T> {
  for (let attempt = 1; ; attempt += 1) {
    let yielded = false;
    try {
      for await (const item of read()) {
        yielded = true;
        yield item;
      }
      return;
    } catch (error) {
      if (yielded || attempt >= attempts || !retryable(error)) throw error;
    }
  }
}

async function* readSheets(path: string, limits: StreamLimits): AsyncGenerator<SheetStream> {
  const maxSheets = limits.maxSheets ?? DEFAULT_MAX_SHEETS;
  const maxCellChars = limits.maxCellChars ?? DEFAULT_MAX_CELL_CHARS;
  let sheets = 0;
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(path, {
    sharedStrings: "cache",
    styles: "cache",
    hyperlinks: "ignore",
    worksheets: "emit",
  });
  for await (const sheet of reader) {
    sheets += 1;
    if (sheets > maxSheets) throw new SpreadsheetLimitError("sheets");
    const name = String((sheet as unknown as { name?: unknown }).name ?? "");
    async function* rows(): AsyncGenerator<SheetRow> {
      let count = 0;
      for await (const row of sheet) {
        count += 1;
        if (count > limits.maxRows) throw new SpreadsheetLimitError("rows");
        const raw = (row.values as unknown[]).slice(1);
        if (raw.length > limits.maxColumns) throw new SpreadsheetLimitError("columns");
        const cells = Array.from(raw, plainCell);
        for (const cell of cells) {
          if (typeof cell === "string" && cell.length > maxCellChars)
            throw new SpreadsheetLimitError("cell");
        }
        yield { number: row.number, cells };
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
