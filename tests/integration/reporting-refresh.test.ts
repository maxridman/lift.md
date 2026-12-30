import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Client, Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { syncCatalog } from "../../src/modules/identity";
import { getStartFigures, refreshReports } from "../../src/modules/reporting";
import { createLead } from "../../src/modules/sales";
import { PERMISSION_CODES, systemActor, type UserActor } from "../../src/platform/actor";
import { Forbidden } from "../../src/platform/problem";
import { newId } from "../../src/platform/ids";
import { refreshReportsHandler } from "../../src/worker/handlers/reporting";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/* M7 phase 2 (ADR-060): the reporting views refresh as a whole, logged, one at a time. */
describeWithDb("reporting refresh", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  const worker = systemActor("worker:reporting.refresh", ["reporting.refresh"], {
    requestId: newId(),
  });

  const pipeline = async () =>
    (
      await db.execute<{ stage: string; n: number }>(
        sql`SELECT stage, n FROM reporting.mv_sales_pipeline ORDER BY stage`,
      )
    ).rows;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    admin = {
      kind: "user",
      userId: await createUser(db, { role: "global_admin" }),
      role: "global_admin",
      permissions: new Set(PERMISSION_CODES),
      requestId: newId(),
    };
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("is filled by the migration, and shows new data only after a refresh", async () => {
    expect(await pipeline()).toEqual([]);
    expect((await getStartFigures(db, admin)).refresh).toEqual({ asOf: null, lastFailedAt: null });

    const at = new Date("2026-12-13T08:00:00Z");
    const first = await refreshReports(db, worker, { trigger: "nightly" }, { now: () => at });
    expect(first.status).toBe("ok");
    expect(await pipeline()).toEqual([]);
    expect((await getStartFigures(db, admin)).refresh).toEqual({ asOf: at, lastFailedAt: null });

    await createLead(db, admin, {
      title: "Refresh test",
      prospectName: "Demo SRL",
      prospectPhone: "069000000",
      source: "phone",
    });
    expect(await pipeline()).toEqual([]);
    await refreshReports(db, worker, { trigger: "manual" });
    expect(await pipeline()).toEqual([{ stage: "lead", n: 1 }]);
  });

  it("does not wait for readers, and skips while another refresh runs", async () => {
    await refreshReports(db, worker, { trigger: "manual" });
    const other = new Client({ connectionString: database.url });
    await other.connect();
    try {
      // A reader holding the view in an open transaction doesn't block a refresh.
      await other.query("BEGIN");
      await other.query("SELECT count(*) FROM reporting.mv_sales_pipeline");
      expect((await refreshReports(db, worker, { trigger: "manual" })).status).toBe("ok");
      // A refresh in progress (its lock held until commit) makes a second one skip.
      await other.query("SELECT reporting.refresh_all()");
      expect(await refreshReports(db, worker, { trigger: "manual" })).toEqual({
        status: "skipped",
        durationMs: 0,
      });
      await other.query("COMMIT");
    } finally {
      await other.end();
    }
  });

  it("refuses callers without the refresh or overview permission", async () => {
    const reader = systemActor("worker:other", ["reporting.overview.read"], { requestId: newId() });
    await expect(refreshReports(db, reader, { trigger: "manual" })).rejects.toBeInstanceOf(
      Forbidden,
    );
    await expect(
      getStartFigures(db, systemActor("worker:none", [], { requestId: newId() })),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  describe("the worker job", () => {
    const runs = async () =>
      (
        await db.execute<{ trigger: string; status: string; error_code: string | null }>(
          sql`SELECT trigger, status, error_code FROM reporting.refresh_run ORDER BY started_at`,
        )
      ).rows;
    const event = (type: string, occurredAt: Date) => ({
      data: { eventId: newId(), type, occurredAt: occurredAt.toISOString(), payload: {} },
      retryCount: 0,
    });

    it("runs once for a burst of events: a refresh begun after an event covers it", async () => {
      // Earlier tests logged runs at fixed (future) times; move them into the past.
      await db.execute(sql`
        UPDATE reporting.refresh_run SET started_at = now() - interval '1 hour'
         WHERE started_at > now() - interval '1 hour'`);
      const before = (await runs()).length;
      const handle = refreshReportsHandler(db, 2);
      const at = new Date();
      expect(await handle(event("billing.period.closed.v1", at))).toEqual({
        outcome: "ok",
        trigger: "period_closed",
      });
      expect(await handle(event("reporting.refresh_requested.v1", at))).toEqual({
        outcome: "skipped",
        trigger: "manual",
      });
      expect(await handle(event("billing.period.reopened.v1", at))).toMatchObject({
        outcome: "skipped",
      });
      expect(await handle({ data: { trigger: "nightly" }, retryCount: 0 })).toEqual({
        outcome: "ok",
        trigger: "nightly",
      });
      expect((await runs()).slice(before).map((r) => r.trigger)).toEqual([
        "period_closed",
        "nightly",
      ]);
      expect(await handle({ data: { what: 1 }, retryCount: 0 })).toEqual({
        outcome: "invalid_job",
      });
    });

    it("logs a failure, keeps the old data readable, and tells the admins on the last retry", async () => {
      const handle = refreshReportsHandler(db, 2);
      const other = new Client({ connectionString: database.url });
      await other.connect();
      try {
        // A view held by another refresh: this one gives up after its lock timeout.
        await other.query("BEGIN");
        await other.query("REFRESH MATERIALIZED VIEW reporting.mv_sales_pipeline");
        const job = { data: { trigger: "nightly" }, retryCount: 2 };
        const outcome = await handle(job).then(
          (r) => r,
          (e: unknown) => e,
        );
        expect(outcome).toBeInstanceOf(Error);
        await other.query("ROLLBACK");
      } finally {
        await other.end();
      }
      expect((await runs()).at(-1)).toEqual({
        trigger: "nightly",
        status: "failed",
        error_code: "55P03",
      });
      expect(await pipeline()).toEqual([{ stage: "lead", n: 1 }]);
      const alerts = await db.execute<{ data: { errorCode: string } }>(sql`
        SELECT data FROM notifications.notification
         WHERE template = 'reporting.refresh.failed' AND user_id = ${admin.userId}`);
      expect(alerts.rows.map((r) => r.data)).toEqual([{ errorCode: "55P03" }]);
      expect((await getStartFigures(db, admin)).refresh).toMatchObject({
        lastFailedAt: expect.any(Date),
      });
    }, 20_000);
  });
});
