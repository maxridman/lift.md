import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { createFakeTenderFeed, type FakeTenderFeed } from "../../src/integrations/mtender/fake";
import { DEFAULT_RULES, runTenderSync } from "../../src/modules/tenders";
import { systemActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { loadFixture, MATCHING, NOT_MATCHING } from "../factories/mtender";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * The daily read of MTender (ADR-095) on the fake feed: matching processes
 * are kept once, the cursor moves on, kept tenders follow the source, a
 * broken answer doesn't stop the run, and nothing runs twice at once.
 */
describeWithDb("tenders sync", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let feed: FakeTenderFeed;
  const worker = systemActor("worker:tenders", ["tenders.settings"], { requestId: newId() });
  const NOW = new Date("2026-12-19T07:00:00Z");
  const now = () => NOW;
  const sync = (over: { ourIdno?: string | null; now?: () => Date } = {}) =>
    runTenderSync(db, worker, { feed, ourIdno: over.ourIdno ?? null, now: over.now ?? now });

  const tenders = async () =>
    (
      await db.execute<{
        ocid: string;
        decision: string;
        open_until: Date | null;
        bid_deadline: Date | null;
      }>(sql`SELECT ocid, decision, open_until, bid_deadline FROM tenders.tender ORDER BY ocid`)
    ).rows;
  const state = async () =>
    (
      await db.execute<{ cursor: string | null; last_error: string | null }>(
        sql`SELECT cursor, last_error FROM tenders.sync_state WHERE source = 'mtender'`,
      )
    ).rows[0]!;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
    db = drizzle(pool);
  });
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });
  beforeEach(async () => {
    await db.execute(
      sql`TRUNCATE tenders.participation_lot, tenders.participation, tenders.tender CASCADE`,
    );
    await db.execute(
      sql`UPDATE tenders.sync_state SET cursor = NULL, started_at = NULL, finished_at = NULL, last_ok_at = NULL, last_error = NULL`,
    );
    feed = createFakeTenderFeed();
    let minute = 0;
    for (const ocid of [...Object.values(MATCHING), ...Object.values(NOT_MATCHING)]) {
      minute += 1;
      feed.put(ocid, loadFixture(ocid), `2026-12-18T10:${String(minute).padStart(2, "0")}:00Z`);
    }
  });

  it("starts with the plan's rules", async () => {
    const rows = (
      await db.execute<{ kind: string; value: string }>(
        sql`SELECT kind, value FROM tenders.rule WHERE active`,
      )
    ).rows;
    const of = (kind: string) =>
      rows
        .filter((r) => r.kind === kind)
        .map((r) => r.value)
        .sort();
    expect(of("cpv")).toEqual([...DEFAULT_RULES.cpv].sort());
    expect(of("keyword")).toEqual([...DEFAULT_RULES.keywords].sort());
  });

  it("keeps the matching processes once and moves the cursor", async () => {
    expect(await sync()).toMatchObject({
      outcome: "done",
      counts: { read: 12, matched: 7, created: 7, updated: 0, failed: 0 },
      cursor: "2026-12-18T10:12:00.000Z",
    });
    const kept = await tenders();
    expect(kept.map((t) => t.ocid).sort()).toEqual(Object.values(MATCHING).sort());
    expect(kept.every((t) => t.decision === "suggested")).toBe(true);
    expect(kept.filter((t) => t.open_until !== null).map((t) => t.ocid)).toEqual([
      MATCHING.openMaintenance,
    ]);

    const calls = feed.calls.get;
    expect(await sync()).toMatchObject({ outcome: "done", counts: { read: 0, created: 0 } });
    expect(feed.calls.get).toBe(calls);
    expect(await tenders()).toHaveLength(7);
    const audit = (
      await db.execute<{ action: string }>(
        sql`SELECT action FROM audit.audit_log WHERE entity_type = 'tender_sync' ORDER BY occurred_at`,
      )
    ).rows;
    expect(audit.map((a) => a.action)).toEqual(["tenders.sync.done", "tenders.sync.done"]);
  });

  it("stops after its time budget and goes on from the cursor next run", async () => {
    const filler = loadFixture(Object.values(NOT_MATCHING)[0]!);
    for (let i = 0; i < 150; i += 1) {
      const at = new Date(Date.UTC(2026, 11, 17, 0, i)).toISOString();
      feed.put(`ocds-b3wdp1-MD-9${String(i).padStart(12, "0")}`, filler, at);
    }
    let calls = 0;
    // The first reading of the clock starts the run; every later one is 41 minutes on.
    const late = () => (calls++ === 0 ? NOW : new Date(NOW.getTime() + 41 * 60_000));
    expect(await sync({ now: late })).toMatchObject({
      outcome: "done",
      counts: { read: 100 },
      cursor: new Date(Date.UTC(2026, 11, 17, 0, 99)).toISOString(),
    });
    expect(await sync()).toMatchObject({ outcome: "done", counts: { read: 62, created: 7 } });
  });

  it("says since when its tenders are new: the last good run, across a failed one", async () => {
    const T1 = new Date("2026-12-19T05:00:00Z");
    const T3 = new Date("2026-12-19T07:00:00Z");
    expect(await sync({ now: () => T1 })).toMatchObject({ outcome: "done", since: new Date(0) });
    feed.fail("down");
    expect(await sync({ now: () => new Date("2026-12-19T06:00:00Z") })).toMatchObject({
      outcome: "failed",
    });
    feed.fail(null);
    expect(await sync({ now: () => T3 })).toMatchObject({ outcome: "done", since: T1 });
  });

  it("follows a kept tender when MTender changes its deadline", async () => {
    await sync();
    const changed = loadFixture(MATCHING.openMaintenance) as {
      records: {
        compiledRelease: { ocid: string; tender?: { tenderPeriod?: { endDate?: string } } };
      }[];
    };
    const stage = changed.records.find((r) => r.compiledRelease.ocid.includes("-EV-"))!;
    stage.compiledRelease.tender!.tenderPeriod!.endDate = "2026-12-30T12:00:00Z";
    feed.put(MATCHING.openMaintenance, changed, "2026-12-18T12:00:00Z");
    expect(await sync()).toMatchObject({ counts: { read: 1, updated: 1, created: 0 } });
    const row = (await tenders()).find((t) => t.ocid === MATCHING.openMaintenance)!;
    expect(new Date(row.bid_deadline!).toISOString()).toBe("2026-12-30T12:00:00.000Z");
    expect(new Date(row.open_until!).toISOString()).toBe("2026-12-30T12:00:00.000Z");
  });

  it("closes a kept tender when MTender cancels it", async () => {
    await sync();
    const changed = loadFixture(MATCHING.openMaintenance) as {
      records: { compiledRelease: { ocid: string; tender?: { status?: string } } }[];
    };
    const stage = changed.records.find((r) => r.compiledRelease.ocid.includes("-EV-"))!;
    stage.compiledRelease.tender!.status = "cancelled";
    feed.put(MATCHING.openMaintenance, changed, "2026-12-18T12:00:00Z");
    expect(await sync()).toMatchObject({ counts: { read: 1, updated: 1 } });
    const row = (
      await db.execute<{ tender_status: string; open_until: string | null }>(
        sql`SELECT tender_status, open_until FROM tenders.tender WHERE ocid = ${MATCHING.openMaintenance}`,
      )
    ).rows[0]!;
    expect(row).toEqual({ tender_status: "cancelled", open_until: null });
  });

  it("counts a broken process and goes on", async () => {
    feed.put("ocds-b3wdp1-MD-1000000000001", { message: "EHOSTUNREACH" }, "2026-12-18T11:00:00Z");
    expect(await sync()).toMatchObject({
      outcome: "done",
      counts: { read: 13, created: 7, failed: 1 },
    });
    expect((await state()).last_error).toMatch(/^1 skipped: ocds-b3wdp1-MD-1000000000001/);
  });

  it("reads a process again next run when the source failed on it", async () => {
    feed.failProcess(MATCHING.russian, "HTTP 502");
    expect(await sync()).toMatchObject({ outcome: "failed", counts: { failed: 1 } });
    expect(await state()).toMatchObject({ cursor: null });
    expect((await state()).last_error).toMatch(/^1 not read, tried again next run/);

    feed.failProcess(MATCHING.russian, null);
    expect(await sync()).toMatchObject({ outcome: "done", counts: { created: 1, failed: 0 } });
    expect((await tenders()).map((t) => t.ocid)).toContain(MATCHING.russian);

    feed.put(MATCHING.titleOnly, loadFixture(MATCHING.titleOnly), "2026-12-18T12:00:00Z");
    feed.failProcess(MATCHING.titleOnly, "HTTP 404", false);
    expect(await sync()).toMatchObject({ outcome: "done", counts: { failed: 1 } });
    expect((await state()).cursor).toBe("2026-12-18T12:00:00.000Z");
  });

  it("a run that lost its claim to a newer one stops without moving the cursor", async () => {
    const takeover = new Date(NOW.getTime() + 60_000);
    const original = feed.listChanged.bind(feed);
    let first = true;
    feed.listChanged = async (cursor) => {
      if (first) {
        first = false;
        await db.execute(sql`UPDATE tenders.sync_state SET started_at = ${takeover.toISOString()}`);
      }
      return original(cursor);
    };
    expect(await sync()).toMatchObject({
      outcome: "failed",
      error: "the run lost its claim to a newer run",
    });
    expect(await state()).toMatchObject({ cursor: null, last_error: null });
  });

  it("keeps the cursor when the feed is down, and records the error", async () => {
    feed.fail("HTTP 503");
    expect(await sync()).toEqual({
      outcome: "failed",
      counts: { read: 0, matched: 0, created: 0, updated: 0, failed: 0 },
      error: "HTTP 503",
    });
    expect(await state()).toEqual({ cursor: null, last_error: "HTTP 503" });
  });

  it("starts from the look-back window and never runs twice at once", async () => {
    await db.execute(sql`UPDATE tenders.setting SET lookback_days = 1`);
    expect(await sync()).toMatchObject({ counts: { read: 12 } });
    await db.execute(sql`UPDATE tenders.setting SET lookback_days = 90`);

    await db.execute(
      sql`UPDATE tenders.sync_state SET started_at = ${NOW}, finished_at = NULL, cursor = NULL`,
    );
    expect(await sync()).toEqual({ outcome: "skipped", reason: "running" });
    const later = () => new Date(NOW.getTime() + 3 * 3_600_000);
    expect(await sync({ now: later })).toMatchObject({ outcome: "done" });
  });

  it("suggests won or lost on a tender we take part in", async () => {
    await sync();
    const [t] = (
      await db.execute<{ id: string }>(
        sql`SELECT id FROM tenders.tender WHERE ocid = ${MATCHING.titleOnly}`,
      )
    ).rows;
    const by = await createUser(db, { role: "procurement" });
    await db.execute(
      sql`UPDATE tenders.tender SET decision = 'participate', decided_by = ${by}, decided_at = now() WHERE id = ${t!.id}`,
    );
    await db.execute(
      sql`INSERT INTO tenders.participation (tender_id, created_by, updated_by) VALUES (${t!.id}, ${by}, ${by})`,
    );
    feed.put(MATCHING.titleOnly, loadFixture(MATCHING.titleOnly), "2026-12-18T13:00:00Z");
    await sync({ ourIdno: "1003600126117" });
    const [p] = (
      await db.execute<{ suggested_outcome: string | null }>(
        sql`SELECT suggested_outcome FROM tenders.participation WHERE tender_id = ${t!.id}`,
      )
    ).rows;
    expect(p!.suggested_outcome).toBe("won");
  });

  it("refuses an actor without tenders.settings", async () => {
    const reader = systemActor("worker:tenders", ["tenders.read"], { requestId: newId() });
    await expect(runTenderSync(db, reader, { feed, ourIdno: null, now })).rejects.toThrow(
      Forbidden,
    );
  });
});
