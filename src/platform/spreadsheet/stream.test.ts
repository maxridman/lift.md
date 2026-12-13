import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import ExcelJS from "exceljs";
import { afterAll, describe, expect, it } from "vitest";

import {
  isLostWorkbookPart,
  plainCell,
  readWorkbook,
  retryBeforeFirstSheet,
  SpreadsheetLimitError,
  streamWorkbook,
  writeWorkbook,
} from "./stream";

const dir = mkdtempSync(join(tmpdir(), "sheet-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function write(name: string, fill: (wb: ExcelJS.Workbook) => void): Promise<string> {
  const wb = new ExcelJS.Workbook();
  fill(wb);
  const path = join(dir, name);
  await wb.xlsx.writeFile(path);
  return path;
}

async function collect(path: string, limits = { maxRows: 100, maxColumns: 20 }) {
  const out: { name: string; rows: unknown[][] }[] = [];
  for await (const sheet of streamWorkbook(path, limits)) {
    const rows: unknown[][] = [];
    for await (const row of sheet.rows) rows.push(row.cells);
    out.push({ name: sheet.name, rows });
  }
  return out;
}

describe("streamWorkbook", () => {
  it("yields every sheet in order with plain cell values", async () => {
    const path = await write("a.xlsx", (wb) => {
      const a = wb.addWorksheet("Company");
      a.addRow([1003600044662, new Date(Date.UTC(2003, 5, 17)), "text", null, true]);
      a.addRow([
        { richText: [{ text: "Rich " }, { text: "text" }] },
        { formula: "1+1", result: 2 },
      ]);
      wb.addWorksheet("Clasificare nelicenţiate").addRow(["43.29", "Lucrări"]);
    });
    const sheets = await collect(path);
    expect(sheets.map((s) => s.name)).toEqual(["Company", "Clasificare nelicenţiate"]);
    expect(sheets[0]!.rows[0]).toEqual([
      1003600044662,
      new Date(Date.UTC(2003, 5, 17)),
      "text",
      null,
      true,
    ]);
    expect(sheets[0]!.rows[1]).toEqual(["Rich text", 2]);
    expect(sheets[1]!.rows).toEqual([["43.29", "Lucrări"]]);
  });

  it("stops at the row and column limits", async () => {
    const path = await write("b.xlsx", (wb) => {
      const s = wb.addWorksheet("S");
      for (let i = 0; i < 5; i += 1) s.addRow([i, i, i]);
    });
    await expect(collect(path, { maxRows: 3, maxColumns: 20 })).rejects.toBeInstanceOf(
      SpreadsheetLimitError,
    );
    await expect(collect(path, { maxRows: 100, maxColumns: 2 })).rejects.toThrow(/columns/);
  });
});

describe("plainCell", () => {
  it("reduces ExcelJS values", () => {
    expect(plainCell(undefined)).toBeNull();
    expect(plainCell({ text: "link", hyperlink: "https://x" })).toBe("link");
    expect(plainCell({ error: "#N/A" })).toBeNull();
    expect(plainCell({ formula: "A1", result: { error: "#REF!" } })).toBeNull();
    expect(plainCell(Symbol.iterator)).toBeNull();
  });
});

describe("writeWorkbook and readWorkbook", () => {
  it("round-trips sheets, headers and rows, and enforces the row limit", async () => {
    const bytes = await writeWorkbook([
      { name: "Clienti", header: ["external_ref", "legal_name"], rows: [["C-1", "Dacia"]] },
      { name: "Cladiri", header: ["external_ref"] },
    ]);
    const seen: { name: string; rows: unknown[][] }[] = [];
    for await (const sheet of readWorkbook(bytes, { maxRows: 10, maxColumns: 10 })) {
      const rows: unknown[][] = [];
      for await (const row of sheet.rows) rows.push(row.cells);
      seen.push({ name: sheet.name, rows });
    }
    expect(seen).toEqual([
      {
        name: "Clienti",
        rows: [
          ["external_ref", "legal_name"],
          ["C-1", "Dacia"],
        ],
      },
      { name: "Cladiri", rows: [["external_ref"]] },
    ]);
    const tooMany = async () => {
      for await (const sheet of readWorkbook(bytes, { maxRows: 1, maxColumns: 10 })) void sheet;
    };
    await expect(tooMany()).rejects.toBeInstanceOf(SpreadsheetLimitError);
  });
});

describe("retryBeforeFirstSheet", () => {
  const lost = () => new TypeError("Cannot read properties of undefined (reading 'sheets')");
  async function drain<T>(it: AsyncIterable<T>): Promise<T[]> {
    const out: T[] = [];
    for await (const item of it) out.push(item);
    return out;
  }

  it("reads again when the workbook part was lost before the first sheet", async () => {
    let reads = 0;
    const read = async function* () {
      reads += 1;
      if (reads < 3) throw lost();
      yield "Company";
    };
    expect(await drain(retryBeforeFirstSheet(read, isLostWorkbookPart))).toEqual(["Company"]);
    expect(reads).toBe(3);
  });

  it("gives up after the last attempt and passes other errors on at once", async () => {
    let reads = 0;
    const always = async function* () {
      reads += 1;
      yield* [];
      throw lost();
    };
    await expect(drain(retryBeforeFirstSheet(always, isLostWorkbookPart, 2))).rejects.toThrow(
      "reading 'sheets'",
    );
    expect(reads).toBe(2);
    const other = async function* () {
      reads += 1;
      yield* [];
      throw new Error("bad zip");
    };
    reads = 0;
    await expect(drain(retryBeforeFirstSheet(other, isLostWorkbookPart))).rejects.toThrow(
      "bad zip",
    );
    expect(reads).toBe(1);
  });

  it("never reads again once a sheet was yielded", async () => {
    let reads = 0;
    const read = async function* () {
      reads += 1;
      yield "Company";
      throw lost();
    };
    await expect(drain(retryBeforeFirstSheet(read, isLostWorkbookPart))).rejects.toThrow(TypeError);
    expect(reads).toBe(1);
  });
});
