import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import ExcelJS from "exceljs";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  isLostWorkbookPart,
  plainCell,
  readWorkbook,
  retryBeforeFirstSheet,
  SpreadsheetLimitError,
  SpreadsheetZipError,
  type StreamLimits,
  STREAM_IN_MEMORY_MAX_BYTES,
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

/** Set per mode below: 0 streams every file, undefined uses the default (small files whole). */
let inMemoryMaxBytes: number | undefined;

async function collect(path: string, limits: StreamLimits = { maxRows: 100, maxColumns: 20 }) {
  const out: { name: string; rows: unknown[][] }[] = [];
  for await (const sheet of streamWorkbook(path, { inMemoryMaxBytes, ...limits })) {
    const rows: unknown[][] = [];
    for await (const row of sheet.rows) rows.push(row.cells);
    out.push({ name: sheet.name, rows });
  }
  return out;
}

describe.each([
  ["streaming", 0],
  ["small file in memory", undefined],
])("streamWorkbook (%s)", (_mode, maxBytes) => {
  beforeEach(() => {
    inMemoryMaxBytes = maxBytes;
  });
  afterEach(() => {
    inMemoryMaxBytes = undefined;
  });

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

  it("stops at the sheet count and cell length limits", async () => {
    const path = await write("c.xlsx", (wb) => {
      wb.addWorksheet("A").addRow(["x".repeat(50)]);
      wb.addWorksheet("B").addRow(["y"]);
      wb.addWorksheet("C").addRow(["z"]);
    });
    await expect(collect(path, { maxRows: 10, maxColumns: 5, maxSheets: 2 })).rejects.toThrow(
      /sheets/,
    );
    await expect(collect(path, { maxRows: 10, maxColumns: 5, maxCellChars: 49 })).rejects.toThrow(
      /cell/,
    );
    expect(
      await collect(path, { maxRows: 10, maxColumns: 5, maxSheets: 3, maxCellChars: 50 }),
    ).toHaveLength(3);
  });

  it("checks the zip before parsing and refuses a bomb", async () => {
    const path = await write("d.xlsx", (wb) => {
      const s = wb.addWorksheet("S");
      for (let i = 0; i < 2_000; i += 1) s.addRow(["same text in every row", 1, 2, 3]);
    });
    const tight = { maxEntries: 100, maxTotalBytes: 10_000_000, maxRatio: 2, ratioFloor: 0 };
    const error = await collect(path, { maxRows: 5_000, maxColumns: 5, zip: tight }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(SpreadsheetZipError);
    expect((error as SpreadsheetZipError).reason).toBe("ratio");
    await expect(
      collect(path, { maxRows: 5_000, maxColumns: 5, zip: { ...tight, maxTotalBytes: 1_000 } }),
    ).rejects.toThrow(/total_size/);
    // The default limits let an ordinary workbook through.
    expect(await collect(path, { maxRows: 5_000, maxColumns: 5 })).toHaveLength(1);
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

  it("reads a small file in memory, so the streaming reader can't lose a part", async () => {
    // CI, 2026-12-13: a 10 KB uploaded register file failed every streaming
    // read with ExcelJS's lost workbook part. Small files skip that reader.
    const path = await write("small.xlsx", (wb) => {
      const s = wb.addWorksheet("Company");
      s.addRow(["name", "code"]);
      s.addRow(["SRL ALFA", 1]);
      wb.addWorksheet("Other").addRow(["x"]);
    });
    const broken = vi.spyOn(ExcelJS.stream.xlsx, "WorkbookReader").mockImplementation(() => {
      throw lost();
    });
    try {
      expect(await collect(path)).toEqual([
        {
          name: "Company",
          rows: [
            ["name", "code"],
            ["SRL ALFA", 1],
          ],
        },
        { name: "Other", rows: [["x"]] },
      ]);
      expect(broken).not.toHaveBeenCalled();
    } finally {
      broken.mockRestore();
    }
    expect(STREAM_IN_MEMORY_MAX_BYTES).toBeGreaterThanOrEqual(1024 * 1024);
  });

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
