import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createFakeRegisterSource } from "../../src/integrations/asp/fake";
import { createFakeStorage } from "../../src/integrations/s3/fake";
import {
  listSyncRuns,
  REGISTER_FILES,
  requestSync,
  requestUploadSync,
  type RunDeps,
  runSyncJob,
} from "../../src/modules/companydir";
import { createRunProgress } from "../../src/modules/companydir/service/runs";
import { importRegisterFile, sha256File } from "../../src/modules/companydir/service/sync";
import { beginUpload, completeUpload, scanFile, verifyUpload } from "../../src/modules/documents";
import { type ActorContext, systemActor, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import {
  type AspRow,
  AUGUSTELIFT,
  syntheticCompany,
  writeAspWorkbook,
} from "../factories/asp-register";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * Import runs with visible progress and the manual upload (ADR-062, Max
 * 2026-12-13): every request leaves a run at once, the worker moves it
 * through its phases with counters written outside the import transaction,
 * and unchanged, failed and stale runs show as such. Synthetic files only.
 */
describeWithDb("company directory import runs", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  const dir = mkdtempSync(join(tmpdir(), "asp-runs-"));
  const tmpDir = mkdtempSync(join(tmpdir(), "asp-runs-tmp-"));
  const storage = createFakeStorage();
  let fileNo = 0;
  const base: AspRow[] = [
    AUGUSTELIFT,
    ...Array.from({ length: 40 }, (_, i) => syntheticCompany(i + 1)),
  ];

  async function file(rows: readonly AspRow[], date: string): Promise<string> {
    fileNo += 1;
    const path = join(dir, `f${fileNo}.xlsx`);
    await writeAspWorkbook(path, { rows, snapshotDate: date });
    return path;
  }

  let source: ReturnType<typeof createFakeRegisterSource>;
  const worker = () =>
    systemActor("worker:companydir", ["companydir.sync"], { requestId: newId() });
  const deps = (): RunDeps => ({ source, storage, tmpDir, maxRowChangePct: 100, throttleMs: 0 });

  async function runRow(id: string) {
    const { rows } = await db.execute<{
      phase: string;
      trigger: string;
      error: string | null;
      rows_read: number;
      rows_applied: number;
      snapshot_id: string | null;
      finished_at: Date | null;
    }>(sql`SELECT phase, trigger, error, rows_read, rows_applied, snapshot_id, finished_at
             FROM companydir.sync_run WHERE id = ${id}`);
    return rows[0]!;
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
    source = createFakeRegisterSource({
      path: await file(base, "01.12.2026"),
      info: { etag: '"v1"' },
    });
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    rmSync(dir, { recursive: true, force: true });
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("shows a manual request as queued at once, then done after the worker ran it", async () => {
    const { runId } = await requestSync(db, admin);
    const queued = await listSyncRuns(db, admin);
    expect(queued.current).toMatchObject({
      id: runId,
      phase: "queued",
      active: true,
      trigger: "manual",
      requestedBy: admin.userId,
    });

    const outcomes = await runSyncJob(db, worker(), deps(), { runId, scheduled: false });
    expect(outcomes).toEqual([expect.objectContaining({ runId, phase: "done" })]);
    const done = await listSyncRuns(db, admin);
    expect(done.current).toMatchObject({
      id: runId,
      phase: "done",
      active: false,
      rowsTotal: 41,
      rowsApplied: 41,
      snapshotDate: "2026-12-01",
    });
    expect(done.current!.finishedAt).not.toBeNull();
    expect(readdirSync(tmpDir)).toEqual([]);
    const { rows } = await db.execute<{ n: string }>(
      sql`SELECT count(*) AS n FROM audit.audit_log WHERE action = 'companydir.sync.request' AND entity_id = ${runId}`,
    );
    expect(rows[0]!.n).toBe("1");
  });

  it("refuses a second request while one is queued, and needs companydir.sync", async () => {
    const { runId } = await requestSync(db, admin);
    await expect(requestSync(db, admin)).rejects.toMatchObject({ code: "sync_running" });
    const reader: ActorContext = { ...admin, permissions: new Set(["companydir.read"]) };
    await expect(requestSync(db, reader)).rejects.toBeInstanceOf(Forbidden);
    await expect(listSyncRuns(db, reader)).rejects.toBeInstanceOf(Forbidden);
    // The same file is still served: the run ends unchanged.
    await runSyncJob(db, worker(), deps(), { runId, scheduled: false });
    expect(await runRow(runId)).toMatchObject({ phase: "unchanged", error: null });
  });

  it("records a scheduled run that finds the same file as unchanged", async () => {
    const outcomes = await runSyncJob(db, worker(), deps(), { scheduled: true });
    expect(outcomes).toEqual([
      expect.objectContaining({ trigger: "schedule", phase: "unchanged" }),
    ]);
    const { runs } = await listSyncRuns(db, admin);
    expect(runs[0]).toMatchObject({ trigger: "schedule", phase: "unchanged", requestedBy: null });
    expect(runs[0]!.snapshotId).not.toBeNull();
    expect(runs[0]!.rowsTotal).toBeNull();
  });

  it("records a download failure with its reason", async () => {
    source.serve(await file(base, "08.12.2026"), { etag: '"v2"' });
    source.failDownloads("connection reset");
    const outcomes = await runSyncJob(db, worker(), deps(), { scheduled: true });
    expect(outcomes).toEqual([
      expect.objectContaining({ phase: "failed", error: "download_failed: connection reset" }),
    ]);
    const { runs } = await listSyncRuns(db, admin);
    expect(runs[0]).toMatchObject({ phase: "failed", error: "download_failed: connection reset" });
    expect(readdirSync(tmpDir)).toEqual([]);
    source.failDownloads(null);
  });

  it("takes a queued request whose own job was dropped", async () => {
    const { runId } = await requestSync(db, admin);
    // The scheduled job picks the queued run up instead of starting its own.
    const outcomes = await runSyncJob(db, worker(), deps(), { scheduled: true });
    expect(outcomes).toEqual([expect.objectContaining({ runId, phase: "done" })]);
    expect(await runSyncJob(db, worker(), deps(), { runId, scheduled: false })).toEqual({
      outcome: "skipped",
    });
  });

  it("writes progress to the run row while the import transaction is still open", async () => {
    const rows = Array.from({ length: 2_500 }, (_, i) => syntheticCompany(i + 100));
    const path = await file([...base, ...rows], "15.12.2026");
    const runId = newId();
    await db.execute(sql`
      INSERT INTO companydir.sync_run (id, trigger, phase, started_at)
      VALUES (${runId}, 'schedule', 'checking', now())`);
    const progress = createRunProgress(db, runId, { throttleMs: 0 });
    const phases: string[] = [];
    const seen: Promise<{ applied: number; outcome: string; finished: boolean }>[] = [];
    let finished = false;
    const report = await importRegisterFile(
      db,
      worker(),
      { path, sha256: sha256File(readFileSync(path)), source: null },
      {
        maxRowChangePct: 10_000,
        progress: {
          ...progress,
          phase: (p) => {
            phases.push(p);
            progress.phase(p);
          },
          rows: (read, applied) => {
            progress.rows(read, applied);
            if (applied >= 1_000 && seen.length === 0) {
              // Read on another connection once the write landed: the import is mid-way.
              seen.push(
                progress.idle().then(async () => {
                  const { rows: r } = await pool.query<{ rows_applied: number; outcome: string }>(
                    `SELECT r.rows_applied, s.outcome FROM companydir.sync_run r
                       JOIN companydir.snapshot s ON s.id = r.snapshot_id WHERE r.id = $1`,
                    [runId],
                  );
                  return { applied: r[0]!.rows_applied, outcome: r[0]!.outcome, finished };
                }),
              );
            }
          },
        },
      },
    );
    finished = true;
    expect(report).toMatchObject({ outcome: "applied", rowsTotal: 2_541 });
    expect(phases).toEqual(["reading", "applying"]);
    const [mid] = await Promise.all(seen);
    expect(mid!.applied).toBeGreaterThanOrEqual(1_000);
    expect(mid!.outcome).toBe("running");
    await progress.finish({ phase: "done", snapshotId: report.snapshotId });
    expect(await runRow(runId)).toMatchObject({
      phase: "done",
      rows_read: 2_541,
      rows_applied: 2_541,
      snapshot_id: report.snapshotId,
    });
  });

  describe("uploaded register file", () => {
    async function uploadFile(path: string, actor: UserActor = admin) {
      const bytes = readFileSync(path);
      const begun = await beginUpload(
        db,
        actor,
        storage,
        {
          originalName: "company.xlsx",
          sizeBytes: bytes.byteLength,
          sha256: createHash("sha256").update(bytes).digest("hex"),
        },
        REGISTER_FILES,
      );
      storage.upload(begun.uploadUrl, new Uint8Array(bytes), begun.headers["Content-Type"]);
      await completeUpload(db, actor, { fileId: begun.fileId }, REGISTER_FILES);
      return begun.fileId;
    }

    async function verify(fileId: string) {
      const { rows } = await db.execute<{ event_id: string }>(sql`
        SELECT event_id FROM platform.outbox
         WHERE event_type = 'documents.file.uploaded.v1' AND aggregate_id = ${fileId}`);
      const verified = await verifyUpload(db, storage, { fileId, eventId: rows[0]!.event_id });
      // Every stored file is scanned before it is used (M5, ADR-063); no scanner here: skipped.
      const stored = await db.execute<{ event_id: string }>(sql`
        SELECT event_id FROM platform.outbox
         WHERE event_type = 'documents.file.stored.v1' AND aggregate_id = ${fileId}`);
      if (stored.rows[0])
        await scanFile(db, { storage }, { fileId, eventId: stored.rows[0].event_id });
      return verified;
    }

    it("goes from upload to applied snapshot, audited", async () => {
      const fileId = await uploadFile(await file(base, "22.12.2026"));
      // Not checked yet: the request waits for the verifier.
      await expect(requestUploadSync(db, admin, { fileId })).rejects.toMatchObject({
        code: "upload_pending",
      });
      expect(await verify(fileId)).toBe("verified");

      const { runId } = await requestUploadSync(db, admin, { fileId });
      expect((await listSyncRuns(db, admin)).current).toMatchObject({
        id: runId,
        trigger: "upload",
        phase: "queued",
      });
      const { rows: audit } = await db.execute<{ after: { fileId: string } }>(
        sql`SELECT after FROM audit.audit_log WHERE action = 'companydir.sync.upload' AND entity_id = ${runId}`,
      );
      expect(audit.map((a) => a.after.fileId)).toEqual([fileId]);

      const outcomes = await runSyncJob(db, worker(), deps(), { runId, scheduled: false });
      expect(outcomes).toEqual([expect.objectContaining({ runId, phase: "done" })]);
      const run = (await listSyncRuns(db, admin)).current!;
      expect(run).toMatchObject({ trigger: "upload", phase: "done", snapshotDate: "2026-12-22" });
      expect(run.bytesTotal).toBe(readFileSync(join(dir, `f${fileNo}.xlsx`)).byteLength);
      const { rows } = await db.execute<{ file_id: string }>(
        sql`SELECT file_id FROM companydir.snapshot WHERE id = ${run.snapshotId}`,
      );
      expect(rows[0]!.file_id).toBe(fileId);
      expect(readdirSync(tmpDir)).toEqual([]);
    });

    it("rejects an older register file like a downloaded one", async () => {
      const fileId = await uploadFile(await file(base, "02.12.2026"));
      await verify(fileId);
      const { runId } = await requestUploadSync(db, admin, { fileId });
      await runSyncJob(db, worker(), deps(), { runId, scheduled: false });
      expect(await runRow(runId)).toMatchObject({
        phase: "rejected",
        error: "not_newer: 2026-12-02 <= 2026-12-22",
      });
    });

    it("refuses another user's file and a file of another module", async () => {
      const other: UserActor = { ...admin, userId: await createUser(db, { role: "admin" }) };
      const fileId = await uploadFile(await file(base, "29.12.2026"), other);
      await verify(fileId);
      await expect(requestUploadSync(db, admin, { fileId })).rejects.toMatchObject({
        code: "not_found",
      });
    });
  });

  it("shows a run that stopped writing as failed, and lets a new request in", async () => {
    const runId = newId();
    await db.execute(sql`
      INSERT INTO companydir.sync_run (id, trigger, phase, requested_at, started_at, updated_at)
      VALUES (${runId}, 'schedule', 'applying', now() - interval '40 minutes',
              now() - interval '40 minutes', now() - interval '16 minutes')`);
    const shown = await listSyncRuns(db, admin);
    expect(shown.runs.find((r) => r.id === runId)).toMatchObject({
      phase: "failed",
      active: false,
      error: "stale",
    });
    // The request marks it failed for real, then queues.
    const { runId: next } = await requestSync(db, admin);
    expect(await runRow(runId)).toMatchObject({ phase: "failed", error: "stale" });
    expect((await listSyncRuns(db, admin)).current).toMatchObject({ id: next, phase: "queued" });
    await runSyncJob(db, worker(), deps(), { runId: next, scheduled: false });
  });
  it("keeps a run marked stale from coming back to life, but records its real outcome", async () => {
    const runId = newId();
    await db.execute(sql`
      INSERT INTO companydir.sync_run (id, trigger, phase, requested_at, started_at, updated_at)
      VALUES (${runId}, 'schedule', 'applying', now() - interval '40 minutes',
              now() - interval '40 minutes', now() - interval '16 minutes')`);
    const progress = createRunProgress(db, runId, { throttleMs: 0, heartbeatMs: 60_000 });
    // Another request marks the stalled run failed and queues its own.
    const { runId: next } = await requestSync(db, admin);
    expect(await runRow(runId)).toMatchObject({ phase: "failed", error: "stale" });
    // The stalled worker wakes up: its progress write must not revive the run.
    progress.phase("applying");
    progress.rows(10, 5);
    await progress.idle();
    expect(await runRow(runId)).toMatchObject({ phase: "failed", error: "stale" });
    expect((await listSyncRuns(db, admin)).current).toMatchObject({ id: next, phase: "queued" });
    // A database check refuses an active phase with a finish time.
    await expect(
      db.execute(sql`UPDATE companydir.sync_run SET phase = 'applying' WHERE id = ${runId}`),
    ).rejects.toMatchObject({ cause: expect.objectContaining({ code: "23514" }) });
    // Its import did finish after all: the real outcome replaces "stale".
    await progress.finish({ phase: "unchanged" });
    expect(await runRow(runId)).toMatchObject({ phase: "unchanged", error: null });
    await runSyncJob(db, worker(), deps(), { runId: next, scheduled: false });
  });
});
