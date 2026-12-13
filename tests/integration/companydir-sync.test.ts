import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createFakeRegisterSource } from "../../src/integrations/asp/fake";
import {
  importRegisterFile,
  sha256File,
  syncFromSource,
} from "../../src/modules/companydir/service/sync";
import { type ActorContext, systemActor, type UserActor } from "../../src/platform/actor";
import { Forbidden } from "../../src/platform/problem";
import { newId } from "../../src/platform/ids";
import {
  type AspRow,
  AUGUSTELIFT,
  syntheticCompany,
  writeAspWorkbook,
  writeZipBomb,
} from "../factories/asp-register";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * Plan m1-company-directory step 4: first load, an unchanged re-run, one
 * changed leader, a removed row, and files that are rejected without
 * changing anything.
 */
describeWithDb("company directory import", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  const dir = mkdtempSync(join(tmpdir(), "asp-"));
  let fileNo = 0;

  const base: AspRow[] = [
    AUGUSTELIFT,
    ...Array.from({ length: 40 }, (_, i) => syntheticCompany(i + 1)),
  ];

  async function file(
    rows: readonly AspRow[],
    options: { date?: string; headers?: string[]; sheets?: string[] } = {},
  ) {
    fileNo += 1;
    const path = join(dir, `f${fileNo}.xlsx`);
    await writeAspWorkbook(path, {
      rows,
      snapshotDate: options.date,
      headers: options.headers,
      sheets: options.sheets,
    });
    return { path, sha256: sha256File(readFileSync(path)), source: null };
  }

  async function count(query: ReturnType<typeof sql>): Promise<number> {
    const { rows } = await db.execute<{ n: string }>(query);
    return Number(rows[0]!.n);
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    admin = {
      kind: "user",
      userId: await createUser(db, { role: "admin" }),
      role: "admin",
      permissions: new Set(["companydir.sync", "companydir.read"]),
      requestId: newId(),
    };
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    rmSync(dir, { recursive: true, force: true });
  });

  it("refuses an actor without companydir.sync", async () => {
    const reader: ActorContext = { ...admin, permissions: new Set(["companydir.read"]) };
    await expect(importRegisterFile(db, reader, await file(base))).rejects.toBeInstanceOf(
      Forbidden,
    );
  });

  it("loads a first file", async () => {
    const report = await importRegisterFile(db, admin, await file(base, { date: "01.12.2026" }));
    expect(report).toMatchObject({
      outcome: "applied",
      snapshotDate: "2026-12-01",
      rowsTotal: 41,
      rowsNew: 41,
      rowsChanged: 0,
      rowsRemoved: 0,
    });
    const { rows } = await db.execute<{ name_norm: string; status: string; roles: string }>(sql`
      SELECT c.name_norm, c.status,
             (SELECT count(*) FROM companydir.company_role r WHERE r.company_id = c.id AND r.valid_to_snapshot IS NULL) AS roles
        FROM companydir.company c WHERE c.idno = '1003600044662'`);
    expect(rows).toEqual([{ name_norm: "augustelift", status: "active", roles: "3" }]);
    expect(await count(sql`SELECT count(*) AS n FROM companydir.company_change`)).toBe(0);
    expect(await count(sql`SELECT count(*) AS n FROM companydir.activity_code`)).toBe(4);
    expect(
      await count(
        sql`SELECT count(*) AS n FROM audit.audit_log WHERE action = 'companydir.snapshot.apply'`,
      ),
    ).toBe(1);
    expect(
      await count(
        sql`SELECT count(*) AS n FROM platform.outbox WHERE event_type = 'companydir.snapshot.applied.v1'`,
      ),
    ).toBe(1);
  });

  it("reports the same file again as unchanged", async () => {
    const again = await file(base, { date: "01.12.2026" });
    // A byte-identical file: reuse the hash of the first one.
    const { rows } = await db.execute<{ file_sha256: string }>(
      sql`SELECT file_sha256 FROM companydir.snapshot WHERE outcome = 'applied'`,
    );
    const report = await importRegisterFile(db, admin, { ...again, sha256: rows[0]!.file_sha256 });
    expect(report.outcome).toBe("unchanged");
  });

  it("records one changed leader, closes the old role and marks a removed row", async () => {
    const rows = base
      .filter((_, i) => i !== 5)
      .map((row) =>
        row === AUGUSTELIFT
          ? { ...row, "Lista conducătorilor (cu indicarea rolurilor)": "POPA ANA [Lichidator]" }
          : row,
      );
    const report = await importRegisterFile(db, admin, await file(rows, { date: "08.12.2026" }));
    expect(report).toMatchObject({
      outcome: "applied",
      rowsTotal: 40,
      rowsNew: 0,
      rowsChanged: 1,
      rowsRemoved: 1,
    });
    const { rows: changes } = await db.execute<{ kind: string }>(
      sql`SELECT kind::text FROM companydir.company_change ORDER BY kind::text`,
    );
    expect(changes.map((c) => c.kind)).toEqual(["leaders", "removed", "status"]);
    const { rows: roles } = await db.execute<{ person_name: string; open: boolean }>(sql`
      SELECT r.person_name, r.valid_to_snapshot IS NULL AS open FROM companydir.company_role r
        JOIN companydir.company c ON c.id = r.company_id
       WHERE c.idno = '1003600044662' AND r.kind <> 'founder' ORDER BY r.person_name`);
    expect(roles).toEqual([
      { person_name: "POPA ANA", open: true },
      { person_name: "ZAVTUR ALEXEI", open: false },
    ]);
    expect(
      await count(
        sql`SELECT count(*) AS n FROM companydir.company WHERE status = 'in_liquidation'`,
      ),
    ).toBe(1);
    expect(
      await count(sql`SELECT count(*) AS n FROM companydir.company WHERE status = 'removed'`),
    ).toBe(1);
  });

  it("brings a removed company back when it reappears", async () => {
    const report = await importRegisterFile(db, admin, await file(base, { date: "15.12.2026" }));
    expect(report).toMatchObject({ outcome: "applied", rowsChanged: 2, rowsRemoved: 0 });
    expect(
      await count(sql`SELECT count(*) AS n FROM companydir.company WHERE status = 'removed'`),
    ).toBe(0);
  });

  it("keeps duplicate codes as separate flagged rows", async () => {
    const dupes = [...base, syntheticCompany(1, { "Denumirea completă": "SRL Alt Nume" })];
    const report = await importRegisterFile(db, admin, await file(dupes, { date: "22.12.2026" }));
    expect(report).toMatchObject({ outcome: "applied", rowsNew: 1 });
    expect(report.warnings).toMatchObject({ duplicate_code: 1 });
    expect(
      await count(sql`SELECT count(*) AS n FROM companydir.company WHERE duplicate_code`),
    ).toBe(2);
  });

  describe("rejects a file and changes nothing", () => {
    /** A fingerprint of every company row: equal means the file changed nothing. */
    async function snapshotState(): Promise<string> {
      const { rows } = await db.execute<{ s: string }>(sql`
        SELECT md5(string_agg(source_key || row_hash || status || last_seen_snapshot, ',' ORDER BY source_key)) AS s
          FROM companydir.company`);
      return rows[0]!.s;
    }

    it.each([
      [
        "missing header",
        { headers: ["IDNO/ Cod fiscal", "Denumirea completă"] },
        "missing_headers",
      ],
      [
        "missing lookup sheet",
        { sheets: ["Company", "Clasificare nelicenţiate"] },
        "missing_sheet",
      ],
      ["older snapshot date", { date: "01.11.2026" }, "not_newer"],
    ] as const)("%s", async (_label, options, reason) => {
      const before = await snapshotState();
      const report = await importRegisterFile(
        db,
        admin,
        await file(base, { date: "29.12.2026", ...options } as { date?: string }),
      );
      expect(report).toMatchObject({ outcome: "rejected", rejectReason: reason });
      expect(await snapshotState()).toEqual(before);
    });

    it("a zip bomb, from its central directory", async () => {
      const before = await snapshotState();
      fileNo += 1;
      const path = join(dir, `f${fileNo}.xlsx`);
      writeZipBomb(path);
      const report = await importRegisterFile(db, admin, {
        path,
        sha256: sha256File(readFileSync(path)),
        source: null,
      });
      expect(report).toMatchObject({ outcome: "rejected", rejectReason: "too_large" });
      expect(await snapshotState()).toEqual(before);
      const { rows } = await db.execute<{ reject_reason: string }>(
        sql`SELECT reject_reason FROM companydir.snapshot WHERE id = ${report.snapshotId}`,
      );
      expect(rows[0]!.reject_reason).toBe("too_large: zip ratio");
    });

    it("a drop of more than 5 % of rows", async () => {
      const before = await snapshotState();
      const report = await importRegisterFile(
        db,
        admin,
        await file(base.slice(0, 30), { date: "29.12.2026" }),
      );
      expect(report).toMatchObject({ outcome: "rejected", rejectReason: "row_count" });
      expect(await snapshotState()).toEqual(before);
      const { rows } = await db.execute<{ outcome: string; reject_reason: string }>(
        sql`SELECT outcome, reject_reason FROM companydir.snapshot ORDER BY started_at DESC LIMIT 1`,
      );
      expect(rows[0]).toMatchObject({ outcome: "rejected" });
      expect(rows[0]!.reject_reason).toMatch(/^row_count: 30 rows, last file 42$/);
    });
  });

  it("lets the worker run it as a system actor", async () => {
    const worker = systemActor("worker:companydir", ["companydir.sync"], { requestId: newId() });
    const report = await importRegisterFile(
      db,
      worker,
      await file([...base, syntheticCompany(1, { "Denumirea completă": "SRL Alt Nume" })], {
        date: "05.01.2027",
      }),
    );
    expect(report.outcome).toBe("applied");
    const { rows } = await db.execute<{ started_by: string | null }>(
      sql`SELECT started_by FROM companydir.snapshot WHERE id = ${report.snapshotId}`,
    );
    expect(rows[0]!.started_by).toBeNull();
  });

  it("downloads from the source only when the file changed, and removes the copy", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "asp-dl-"));
    const worker = systemActor("worker:companydir", ["companydir.sync"], { requestId: newId() });
    const first = await file(
      [...base, syntheticCompany(1, { "Denumirea completă": "SRL Alt Nume" })],
      {
        date: "12.01.2027",
      },
    );
    const source = createFakeRegisterSource({ path: first.path, info: { etag: '"v1"' } });
    expect((await syncFromSource(db, worker, source, { tmpDir })).outcome).toBe("applied");
    expect((await syncFromSource(db, worker, source, { tmpDir })).outcome).toBe("unchanged");
    expect(source.downloads).toBe(1);
    expect(readdirSync(tmpDir)).toEqual([]);

    const next = await file(
      [...base, syntheticCompany(1, { "Denumirea completă": "SRL Alt Nume" })],
      {
        date: "19.01.2027",
      },
    );
    source.serve(next.path, { etag: '"v2"' });
    const report = await syncFromSource(db, worker, source, { tmpDir });
    expect(report.outcome).toBe("applied");
    expect(source.downloads).toBe(2);
    const { rows } = await db.execute<{ source: { etag: string } }>(
      sql`SELECT source FROM companydir.snapshot WHERE id = ${report.snapshotId}`,
    );
    expect(rows[0]!.source.etag).toBe('"v2"');
    expect(readdirSync(tmpDir)).toEqual([]);
    rmSync(tmpDir, { recursive: true, force: true });
  });

  describe("retries a file whose import did not finish", () => {
    const worker = () =>
      systemActor("worker:companydir", ["companydir.sync"], { requestId: newId() });
    const rows = [...base, syntheticCompany(1, { "Denumirea completă": "SRL Alt Nume" })];

    async function seedSnapshot(sha: string, outcome: string, startedAt: Date, source?: unknown) {
      const id = newId();
      await db.execute(sql`
        INSERT INTO companydir.snapshot (id, file_sha256, outcome, reject_reason, started_at, finished_at, source)
        VALUES (${id}, ${sha}, ${outcome}, ${outcome === "failed" ? "internal_error" : null},
                ${startedAt.toISOString()}, ${outcome === "failed" ? startedAt.toISOString() : null},
                ${source === undefined ? null : JSON.stringify(source)}::jsonb)`);
      return id;
    }

    it("imports a failed file again, in the same snapshot row", async () => {
      const f = await file(rows, { date: "26.01.2027" });
      const id = await seedSnapshot(f.sha256, "failed", new Date(Date.now() - 60_000));
      const report = await importRegisterFile(db, worker(), f);
      expect(report).toMatchObject({ snapshotId: id, outcome: "applied" });
      const { rows: snap } = await db.execute<{ outcome: string; reject_reason: string | null }>(
        sql`SELECT outcome, reject_reason FROM companydir.snapshot WHERE id = ${id}`,
      );
      expect(snap).toEqual([{ outcome: "applied", reject_reason: null }]);
      // Applied now: the same file is seen.
      expect((await importRegisterFile(db, worker(), f)).outcome).toBe("unchanged");
    });

    it("takes over a run that has been running for over 30 minutes, not a recent one", async () => {
      const recent = await file(rows, { date: "02.02.2027" });
      await seedSnapshot(recent.sha256, "running", new Date(Date.now() - 60_000));
      expect((await importRegisterFile(db, worker(), recent)).outcome).toBe("unchanged");

      const stale = await file(rows, { date: "03.02.2027" });
      const id = await seedSnapshot(stale.sha256, "running", new Date(Date.now() - 31 * 60_000));
      expect(await importRegisterFile(db, worker(), stale)).toMatchObject({
        snapshotId: id,
        outcome: "applied",
      });
    });

    it("downloads again when the last download failed", async () => {
      const tmpDir = mkdtempSync(join(tmpdir(), "asp-dl-"));
      const f = await file(rows, { date: "09.02.2027" });
      const source = createFakeRegisterSource({ path: f.path, info: { etag: '"v9"' } });
      const info = await source.latest();
      await seedSnapshot(f.sha256, "failed", new Date(), info);
      const report = await syncFromSource(db, worker(), source, { tmpDir });
      expect(report.outcome).toBe("applied");
      expect(source.downloads).toBe(1);
      rmSync(tmpDir, { recursive: true, force: true });
    });
  });
});
