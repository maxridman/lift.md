import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Client, Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { syncCatalog } from "../../src/modules/identity";
import { getRefreshStatus, refreshReports } from "../../src/modules/reporting";
import { createLead } from "../../src/modules/sales";
import { PERMISSION_CODES, systemActor, type UserActor } from "../../src/platform/actor";
import { Forbidden } from "../../src/platform/problem";
import { newId } from "../../src/platform/ids";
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
    expect(await getRefreshStatus(db, admin)).toEqual({ asOf: null, lastFailedAt: null });

    const at = new Date("2026-12-13T08:00:00Z");
    const first = await refreshReports(db, worker, { trigger: "nightly" }, { now: () => at });
    expect(first.status).toBe("ok");
    expect(await pipeline()).toEqual([]);
    expect(await getRefreshStatus(db, admin)).toEqual({ asOf: at, lastFailedAt: null });

    await createLead(db, admin, {
      title: "Refresh test",
      prospectName: "Demo SRL",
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
      getRefreshStatus(db, systemActor("worker:none", [], { requestId: newId() })),
    ).rejects.toBeInstanceOf(Forbidden);
  });
});
