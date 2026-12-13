import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { vi } from "vitest";

import { importRegisterFile, sha256File } from "../../src/modules/companydir/service/sync";
import { type UserActor } from "../../src/platform/actor";
import {
  type AspRow,
  AUGUSTELIFT,
  syntheticCompany,
  writeAspWorkbook,
} from "../factories/asp-register";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/** How many of the next reads lose the workbook part after their first sheet. */
const lose = vi.hoisted(() => ({ reads: 0 }));

vi.mock("@/platform/spreadsheet", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/platform/spreadsheet")>();
  return {
    ...real,
    async *streamWorkbook(...args: Parameters<typeof real.streamWorkbook>) {
      const failing = lose.reads > 0;
      if (failing) lose.reads -= 1;
      for await (const sheet of real.streamWorkbook(...args)) {
        yield sheet;
        // ExcelJS's own message when it missed xl/workbook.xml (seen in CI).
        if (failing) throw new TypeError("Cannot read properties of undefined (reading 'sheets')");
      }
    },
  };
});

/**
 * ExcelJS's streaming reader sometimes loses the workbook part after a sheet
 * was already handed out (CI, 2026-12-13: an uploaded 10 KB register file was
 * rejected as unreadable). The import reads the whole file again in a fresh
 * transaction, and only a file that fails every read is unreadable.
 */
describeWithDb("company directory import: lost workbook part", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  const dir = mkdtempSync(join(tmpdir(), "asp-retry-"));
  const rows: AspRow[] = [
    AUGUSTELIFT,
    ...Array.from({ length: 10 }, (_, i) => syntheticCompany(i + 1)),
  ];

  async function file(date: string) {
    const path = join(dir, `${date}.xlsx`);
    await writeAspWorkbook(path, { rows, snapshotDate: date });
    return { path, sha256: sha256File(readFileSync(path)), source: null };
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    admin = {
      kind: "user",
      userId: await createUser(db, { role: "admin" }),
      role: "admin",
      permissions: new Set(["companydir.sync"]),
      requestId: "t",
    } as UserActor;
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    rmSync(dir, { recursive: true, force: true });
  });

  it("reads the file again and applies it once", async () => {
    lose.reads = 2;
    const report = await importRegisterFile(db, admin, await file("01.01.2027"), {
      maxRowChangePct: 100,
    });
    expect(report).toMatchObject({ outcome: "applied", rowsTotal: rows.length });
    expect(lose.reads).toBe(0);
  });

  it("calls a file unreadable only after the last read", async () => {
    lose.reads = 3;
    const report = await importRegisterFile(db, admin, await file("02.01.2027"), {
      maxRowChangePct: 100,
    });
    expect(report).toMatchObject({ outcome: "rejected", rejectReason: "unreadable" });
  });
});
