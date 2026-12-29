import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createFakeStorage } from "../../src/integrations/s3/fake";
import {
  commitRegisterImport,
  createClient,
  getImportBatch,
  listImportRows,
  requestImportCommit,
  startRegisterImport,
  validateRegisterImport,
} from "../../src/modules/register";
import {
  PERMISSION_CODES,
  type PermissionCode,
  systemActor,
  type UserActor,
} from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { openPeriods } from "../factories/billing";
import {
  importWorkbook,
  registerFixture,
  type SheetRows,
  testIdno,
} from "../factories/register-import";
import { seedDemoMonth } from "../../scripts/seed/demo-month";
import { demoRegister } from "../../scripts/seed/demo-register";
import { reproduceStatements } from "../../src/modules/billing";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * M1 phase 10 (plan row 10): the register import. The dry run writes
 * nothing; each error names sheet, row, field and code; commit is refused
 * while errors remain; re-importing reports "unchanged"; one changed cell
 * gives one update; size, type and row limits; 600 elevators validate and
 * commit in under 30 s.
 */
describeWithDb("register import", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let importer: UserActor;
  const storage = createFakeStorage();
  const worker = systemActor("worker:register.import", ["register.import"], { requestId: "t" });

  function actor(userId: string, permissions: readonly PermissionCode[]): UserActor {
    return {
      kind: "user",
      userId,
      role: "accounting",
      permissions: new Set(permissions),
      requestId: newId(),
    };
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
    db = drizzle(pool);
    importer = actor(await createUser(db, { role: "accounting" }), PERMISSION_CODES);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  async function dryRun(sheets: SheetRows, by: UserActor = importer) {
    const bytes = await importWorkbook(sheets);
    const { batchId } = await startRegisterImport(db, by, storage, {
      originalName: "registru.xlsx",
      bytes,
    });
    await validateRegisterImport(db, worker, storage, { batchId });
    return { batchId, batch: await getImportBatch(db, importer, batchId) };
  }

  async function commit(batchId: string, by: UserActor = importer) {
    await requestImportCommit(db, by, { batchId });
    const onBehalf = systemActor("worker:register.import", [...by.permissions], {
      requestId: newId(),
      onBehalfOf: by.userId,
    });
    return commitRegisterImport(db, onBehalf, { batchId }, openPeriods);
  }

  async function count(table: string, refPrefix: string, column = "external_ref") {
    const { rows } = await db.execute<{ n: string }>(
      sql.raw(`SELECT count(*) AS n FROM register.${table} WHERE ${column} LIKE '${refPrefix}%'`),
    );
    return Number(rows[0]!.n);
  }

  it("validates without writing to the register, then commits, then reports unchanged", async () => {
    const sheets = registerFixture("T1", 3, 2);
    const { batchId, batch } = await dryRun(sheets);
    expect(batch.status).toBe("validated");
    expect(batch.errorCount).toBe(0);
    expect(batch.summary.clients).toMatchObject({ create: 3, error: 0 });
    expect(batch.summary.units).toMatchObject({ create: 6 });
    expect(await count("client", "T1-")).toBe(0);

    expect(await commit(batchId)).toBe("committed");
    expect((await getImportBatch(db, importer, batchId)).status).toBe("committed");
    expect(await count("client", "T1-")).toBe(3);
    expect(await count("elevator", "T1-")).toBe(6);
    const { rows: fees } = await db.execute<{ monthly_fee_bani: string; effective: string }>(sql`
      SELECT f.monthly_fee_bani, f.effective::text AS effective FROM register.fee_version f
      JOIN register.contract_unit u ON u.id = f.contract_unit_id
      JOIN register.elevator e ON e.id = u.elevator_id WHERE e.external_ref = 'T1-C1-E1'`);
    expect(fees).toEqual([{ monthly_fee_bani: "125000", effective: "[2026-01-01,)" }]);
    const { rows: audit } = await db.execute<{ n: string }>(sql`
      SELECT count(*) AS n FROM audit.audit_log WHERE action = 'register.client.create'
        AND on_behalf_of = ${importer.userId}`);
    expect(Number(audit[0]!.n)).toBeGreaterThanOrEqual(3);

    const again = await dryRun(sheets);
    for (const sheet of Object.values(again.batch.summary)) {
      expect(sheet).toMatchObject({ create: 0, update: 0, error: 0 });
    }
    expect(again.batch.summary.elevators!.unchanged).toBe(6);
  });

  it("turns one changed cell into exactly one update", async () => {
    const sheets = registerFixture("T2", 2, 1);
    const first = await dryRun(sheets);
    await commit(first.batchId);
    sheets.clients![1]!.legal_address = "bd. Ștefan cel Mare 1";
    sheets.units![0]!.monthly_fee = "1300";
    sheets.units![0]!.fee_from_month = "2026-03";
    const { batchId, batch } = await dryRun(sheets);
    expect(batch.summary.clients).toMatchObject({ update: 1, unchanged: 1 });
    expect(batch.summary.units).toMatchObject({ update: 1, unchanged: 1 });
    expect(await commit(batchId)).toBe("committed");
    const { rows } = await db.execute<{ legal_address: string }>(sql`
      SELECT legal_address FROM register.client WHERE external_ref = 'T2-C2'`);
    expect(rows[0]!.legal_address).toBe("bd. Ștefan cel Mare 1");
    const { rows: fees } = await db.execute<{ monthly_fee_bani: string; effective: string }>(sql`
      SELECT f.monthly_fee_bani, f.effective::text AS effective FROM register.fee_version f
      JOIN register.contract_unit u ON u.id = f.contract_unit_id
      JOIN register.elevator e ON e.id = u.elevator_id WHERE e.external_ref = 'T2-C1-E1'
      ORDER BY lower(f.effective)`);
    expect(fees).toEqual([
      { monthly_fee_bani: "125000", effective: "[2026-01-01,2026-03-01)" },
      { monthly_fee_bani: "130000", effective: "[2026-03-01,)" },
    ]);
  });

  it("adds buildings and elevators to a client that is only in the register", async () => {
    const base = registerFixture("T8", 1, 1);
    await commit((await dryRun(base)).batchId);
    const { batchId, batch } = await dryRun({
      buildings: [
        {
          external_ref: "T8-C1-B2",
          client_ref: "T8-C1",
          type: "residential",
          address_line: "str. Nouă 2",
        },
      ],
      elevators: [{ external_ref: "T8-C1-E9", building_ref: "T8-C1-B2", stops: 5 }],
    });
    const errors = await listImportRows(db, importer, { batchId, onlyErrors: true });
    expect(errors.items.flatMap((r) => r.errors)).toEqual([]);
    expect(batch.summary.buildings).toMatchObject({ create: 1 });
    expect(await commit(batchId)).toBe("committed");
    expect(await count("building", "T8-C1-B2")).toBe(1);
    expect(await count("elevator", "T8-C1-E9")).toBe(1);
  });

  it("gives each elevator an ID from its kind's letter and one company-wide number (ADR-102)", async () => {
    const base = registerFixture("TK", 1, 1);
    await commit((await dryRun(base)).batchId);
    const ok = await dryRun({
      buildings: [
        {
          external_ref: "TK-B-BO",
          client_ref: "TK-C1",
          type: "residential",
          address_line: "bd. Dacia 8",
          // An old file's Code Area column is ignored, not refused.
          code_area: "bo",
        },
        {
          external_ref: "TK-B-DU",
          client_ref: "TK-C1",
          type: "residential",
          address_line: "str. Ialoveni 136",
          locality: "Durlesti",
        },
      ],
      elevators: [
        { external_ref: "TK-E-1", building_ref: "TK-B-BO" },
        { external_ref: "TK-E-2", building_ref: "TK-B-BO", kind: "lifting_platform" },
        { external_ref: "TK-E-3", building_ref: "TK-B-DU", kind: "freight_elevator" },
      ],
    });
    const errors = await listImportRows(db, importer, { batchId: ok.batchId, onlyErrors: true });
    expect(errors.items).toEqual([]);
    expect(await commit(ok.batchId)).toBe("committed");
    const { rows } = await db.execute<{ code: string }>(sql`
      SELECT internal_code AS code FROM register.elevator
       WHERE external_ref LIKE 'TK-E-%' ORDER BY external_ref`);
    const codes = rows.map((r) => r.code);
    expect(codes.map((c) => c[0])).toEqual(["L", "P", "L"]);
    for (const c of codes) expect(c).toMatch(/^[LEPTX][1-9][0-9]{4}$/);
    const numbers = codes.map((c) => Number(c.slice(1)));
    expect(new Set(numbers).size).toBe(3);
    expect(Math.min(...numbers)).toBeGreaterThanOrEqual(10001);
  });

  it("fills a map pin from Latitude/Longitude only where a building has none (ADR-071)", async () => {
    const base = registerFixture("TP", 1, 1);
    await commit((await dryRun(base)).batchId);
    const pinOf = async (ref: string) => {
      const { rows } = await db.execute<{
        lat: string | null;
        src: string | null;
        checked: boolean;
      }>(
        sql`SELECT lat::text, location_source AS src, location_checked_at IS NOT NULL AS checked
              FROM register.building WHERE external_ref = ${ref}`,
      );
      return rows[0];
    };
    const ref = String(base.buildings![0]!.external_ref);
    const withPin = [{ ...base.buildings![0]!, latitude: "47.0301", longitude: "28.8402" }];
    const first = await dryRun({ buildings: withPin });
    expect(first.batch.summary.buildings).toMatchObject({ update: 1 });
    expect(await commit(first.batchId)).toBe("committed");
    expect(await pinOf(ref)).toEqual({ lat: "47.030100", src: "import", checked: false });

    const moved = [{ ...base.buildings![0]!, latitude: "47.5", longitude: "28.5" }];
    const second = await dryRun({ buildings: moved });
    expect(second.batch.summary.buildings).toMatchObject({ unchanged: 1, update: 0 });
    expect((await pinOf(ref))!.lat).toBe("47.030100");
  });

  it("updates one fee from a units-only file for a contract and elevator in the register", async () => {
    const base = registerFixture("T9", 1, 1);
    await commit((await dryRun(base)).batchId);
    const unit = { ...base.units![0]!, monthly_fee: "1400", fee_from_month: "2026-04" };
    const { batchId, batch } = await dryRun({ units: [unit] });
    expect(batch.errorCount).toBe(0);
    expect(batch.summary.units).toMatchObject({ update: 1 });
    expect(await commit(batchId)).toBe("committed");
    const { rows } = await db.execute<{ monthly_fee_bani: string }>(sql`
      SELECT f.monthly_fee_bani FROM register.fee_version f
      JOIN register.contract_unit u ON u.id = f.contract_unit_id
      JOIN register.elevator e ON e.id = u.elevator_id
      WHERE e.external_ref = 'T9-C1-E1' AND upper_inf(f.effective)`);
    expect(rows).toEqual([{ monthly_fee_bani: "140000" }]);
    const { rows: raw } = await db.execute<{ n: string }>(sql`
      SELECT count(*) AS n FROM register.import_row WHERE batch_id = ${batchId} AND raw <> '{}'::jsonb`);
    expect(Number(raw[0]!.n)).toBe(0);
  });

  it("compares emails without case and keeps a policy with parameters set in the app", async () => {
    const base = registerFixture("TA", 1, 1);
    base.clients![0]!.email = "Office@Example.md";
    await commit((await dryRun(base)).batchId);
    base.clients![0]!.email = "office@example.md";
    const { batch } = await dryRun({ clients: base.clients! });
    expect(batch.summary.clients).toMatchObject({ unchanged: 1, update: 0 });
  });

  it("names sheet, row, field and code for each error and refuses the commit", async () => {
    const sheets = registerFixture("T3", 2, 1);
    sheets.clients![0]!.idno = "123";
    sheets.buildings!.push({
      external_ref: "T3-X",
      client_ref: "nobody",
      type: "residential",
      address_line: "x",
    });
    sheets.elevators![1]!.capacity_kg = "patru sute";
    const { batchId, batch } = await dryRun(sheets);
    expect(batch.status).toBe("validated");
    const sorted = (sort: {
      by: "sheet" | "row" | "key" | "outcome" | "problems";
      desc: boolean;
    }) => listImportRows(db, importer, { batchId, onlyErrors: false, sort, limit: 200 });
    const byRow = (await sorted({ by: "row", desc: true })).items.map((r) => r.rowNo);
    expect(byRow).toEqual([...byRow].sort((a, b) => b - a));
    const outcomes = (await sorted({ by: "outcome", desc: false })).items.map((r) => r.outcome);
    expect(outcomes[0]).toBe("error");
    expect(outcomes.lastIndexOf("error")).toBeLessThan(outcomes.indexOf("create"));
    // Rows without a problem are last both ways.
    for (const desc of [false, true]) {
      const { items: rows } = await sorted({ by: "problems", desc });
      expect(rows.at(0)!.errors.length).toBeGreaterThan(0);
      expect(rows.at(-1)!.errors).toEqual([]);
    }
    const page = { batchId, onlyErrors: false, sort: { by: "key" as const, desc: false } };
    const all = (await listImportRows(db, importer, { ...page, limit: 200 })).items;
    const one = await listImportRows(db, importer, { ...page, limit: 2 });
    const two = await listImportRows(db, importer, { ...page, limit: 2, cursor: one.nextCursor });
    expect([...one.items, ...two.items]).toEqual(all.slice(0, 4));

    const { items } = await listImportRows(db, importer, { batchId, onlyErrors: true });
    expect(items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          sheet: "clients",
          rowNo: 2,
          errors: [{ field: "idno", code: "idno" }],
        }),
        expect.objectContaining({
          sheet: "buildings",
          rowNo: 2,
          errors: [{ field: "client_ref", code: "parent_row_invalid" }],
        }),
        expect.objectContaining({
          sheet: "buildings",
          rowNo: 4,
          errors: [{ field: "client_ref", code: "unknown_ref" }],
        }),
        expect.objectContaining({
          sheet: "elevators",
          rowNo: 3,
          errors: [{ field: "capacity_kg", code: "integer" }],
        }),
      ]),
    );
    // Errors cascade down the tree: client 1's building, elevator, contract and unit fail too.
    expect(batch.errorCount).toBe(items.length);
    await expect(requestImportCommit(db, importer, { batchId })).rejects.toMatchObject({
      code: "import_has_errors",
    });
    expect(await count("client", "T3-")).toBe(0);
  });

  it("reports a missing required column on the header row", async () => {
    const bytes = await importWorkbook({ clients: [] });
    // Rebuild with a header lacking legal_address.
    const ExcelJS = (await import("exceljs")).default;
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
    book.getWorksheet("Clienti")!.getRow(1).values = ["external_ref", "legal_name"];
    const broken = new Uint8Array(await book.xlsx.writeBuffer());
    const { batchId } = await startRegisterImport(db, importer, storage, {
      originalName: "x.xlsx",
      bytes: broken,
    });
    await validateRegisterImport(db, worker, storage, { batchId });
    const { items } = await listImportRows(db, importer, { batchId, onlyErrors: true });
    expect(items).toEqual([
      expect.objectContaining({
        sheet: "clients",
        rowNo: 1,
        errors: [{ field: "legal_address", code: "column_missing" }],
      }),
    ]);
  });

  it("writes nothing when the register changed since the dry run", async () => {
    const sheets = registerFixture("T4", 2, 1);
    const { batchId } = await dryRun(sheets);
    // Someone takes client 2's IDNO in the app meanwhile.
    await createClient(db, importer, {
      legalName: "Alt client",
      legalAddress: "x",
      idno: String(sheets.clients![1]!.idno),
    });
    expect(await commit(batchId)).toBe("changed");
    const batch = await getImportBatch(db, importer, batchId);
    expect(batch).toMatchObject({ status: "validated", failureCode: "changed_since_validation" });
    expect(batch.errorCount).toBeGreaterThan(0);
    expect(await count("client", "T4-")).toBe(0);
  });

  it("rolls everything back when the committing user lacks a permission a row needs", async () => {
    const limited = actor(await createUser(db, { role: "admin" }), [
      "register.import",
      "register.client.write",
      "register.read",
    ]);
    const { batchId } = await dryRun(registerFixture("T5", 1, 1), limited);
    await expect(commit(batchId, limited)).rejects.toMatchObject({ code: "forbidden" });
    expect(await count("client", "T5-")).toBe(0);
  });

  it("needs register.import to upload", async () => {
    const reader = actor(importer.userId, ["register.read"]);
    await expect(
      startRegisterImport(db, reader, storage, {
        originalName: "x.xlsx",
        bytes: await importWorkbook({}),
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("refuses a file that is not xlsx and fails a sheet over the row limit", async () => {
    await expect(
      startRegisterImport(db, importer, storage, {
        originalName: "registru.xlsx",
        bytes: new TextEncoder().encode("external_ref,legal_name\n"),
      }),
    ).rejects.toMatchObject({ code: "file_type_not_allowed" });

    const many = Array.from({ length: 5_001 }, (_, i) => ({
      external_ref: `L-${i}`,
      legal_name: "x",
      legal_address: "y",
    }));
    const { batch } = await dryRun({ clients: many });
    expect(batch).toMatchObject({ status: "failed", failureCode: "too_many_rows" });

    const none = await dryRun({});
    expect(none.batch).toMatchObject({ status: "failed", failureCode: "no_known_sheets" });
  });

  it("loads the db:seed demo register cleanly, and a second run changes nothing", async () => {
    const sheets = demoRegister(1) as SheetRows;
    const first = await dryRun(sheets);
    expect(first.batch.errorCount).toBe(0);
    expect(await commit(first.batchId)).toBe("committed");
    const { rows } = await db.execute<{ n: string }>(sql`
      SELECT count(*) AS n FROM register.elevator e
      JOIN register.elevator_qr_tag t ON t.elevator_id = e.id AND t.revoked_at IS NULL
      WHERE e.external_ref LIKE 'DEMO-%'`);
    expect(Number(rows[0]!.n)).toBe(sheets.elevators!.length);
    const again = await dryRun(sheets);
    for (const sheet of Object.values(again.batch.summary)) {
      expect(sheet).toMatchObject({ create: 0, update: 0, error: 0 });
    }

    // M2 phase 12: last month gets stops, parts and draft statements, once.
    const now = new Date("2026-12-12T10:00:00Z");
    const month = await seedDemoMonth(db, importer, now);
    expect(month).toMatchObject({ month: "2026-11", skipped: false });
    expect(month.stops).toBeGreaterThan(5);
    expect(month.parts).toBeGreaterThan(3);
    // Earlier tests in this file add their own contracts to the same database.
    expect(month.statements).toBeGreaterThanOrEqual(sheets.contracts!.length);
    const { rows: billed } = await db.execute<{ idle: string; parts: string }>(sql`
      SELECT count(*) FILTER (WHERE li.calculation->>'idleDays' <> '0') AS idle,
             count(*) FILTER (WHERE li.kind = 'spare_part') AS parts
        FROM billing.statement_line li`);
    expect(Number(billed[0]!.idle)).toBeGreaterThan(0);
    expect(Number(billed[0]!.parts)).toBe(month.parts);
    expect(await seedDemoMonth(db, importer, now)).toMatchObject({ skipped: true });
    expect((await reproduceStatements(db, importer, { month: "2026-11" })).mismatches).toEqual([]);
  }, 60_000);

  it("validates and commits 600 elevators in under 30 seconds", async () => {
    const started = Date.now();
    const { batchId, batch } = await dryRun(registerFixture("P", 120, 5));
    expect(batch.errorCount).toBe(0);
    expect(await commit(batchId)).toBe("committed");
    const seconds = (Date.now() - started) / 1000;
    expect(await count("elevator", "P-")).toBe(600);
    expect(seconds).toBeLessThan(30);
    console.info(`600 elevators: dry run + commit in ${seconds.toFixed(1)} s`);
  }, 60_000);

  it("keeps IDNOs unique inside one file", async () => {
    const sheets = registerFixture("T6", 2, 1);
    sheets.clients![1]!.idno = sheets.clients![0]!.idno!;
    const { batchId } = await dryRun(sheets);
    const { items } = await listImportRows(db, importer, { batchId, onlyErrors: true });
    expect(items[0]).toMatchObject({
      sheet: "clients",
      rowNo: 3,
      errors: [{ field: "idno", code: "idno_taken" }],
    });
    void testIdno;
  });
});
