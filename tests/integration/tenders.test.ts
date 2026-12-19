import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { createFakeTenderFeed } from "../../src/integrations/mtender/fake";
import { syncCatalog } from "../../src/modules/identity";
import {
  addTenderRule,
  decideTender,
  getTender,
  getTenderSettings,
  listTenderLeads,
  listTenders,
  requestTenderSync,
  runTenderSync,
  saveParticipation,
  sendTenderNotices,
  setTenderRuleActive,
  TENDERS_SYNC_REQUESTED,
  updateTenderSettings,
} from "../../src/modules/tenders";
import { type PermissionCode, systemActor, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { loadFixture, MATCHING, NOT_MATCHING } from "../factories/mtender";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * Tenders (ADR-095): the procurement department sees the suggestions,
 * decides Participate or Decline, and fills in the participation; settings
 * belong to admins. Each permission is checked and each change is audited.
 */
describeWithDb("tenders", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let buyer: UserActor;
  let otherBuyerId: string;
  let manager: UserActor;
  let admin: UserActor;
  let technician: UserActor;
  const NOW = new Date("2026-12-19T07:00:00Z");
  const deps = { now: () => NOW };
  const worker = systemActor(
    "worker:tenders",
    ["tenders.read", "tenders.decide", "tenders.bid", "tenders.settings"],
    { requestId: newId() },
  );

  const actor = (userId: string, role: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role,
    permissions: new Set(perms),
    requestId: newId(),
  });
  const audit = async (id: string) =>
    (
      await db.execute<{ action: string }>(
        sql`SELECT action FROM audit.audit_log WHERE entity_id = ${id} ORDER BY occurred_at, id`,
      )
    ).rows.map((r) => r.action);
  const inbox = async (userId: string) =>
    (
      await db.execute<{ template: string; data: Record<string, unknown> }>(
        sql`SELECT template, data FROM notifications.notification WHERE user_id = ${userId} ORDER BY created_at, id`,
      )
    ).rows;
  const idOf = async (ocid: string) =>
    (await db.execute<{ id: string }>(sql`SELECT id FROM tenders.tender WHERE ocid = ${ocid}`))
      .rows[0]!.id;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
    db = drizzle(pool);
    await syncCatalog(db);
    buyer = actor(await createUser(db, { role: "procurement" }), "procurement", [
      "tenders.read",
      "tenders.decide",
      "tenders.bid",
    ]);
    otherBuyerId = await createUser(db, { role: "procurement" });
    manager = actor(await createUser(db, { role: "management" }), "management", ["tenders.read"]);
    admin = actor(await createUser(db, { role: "admin" }), "admin", [
      "tenders.read",
      "tenders.settings",
    ]);
    technician = actor(await createUser(db, { role: "technician" }), "technician", []);
  });
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });
  beforeEach(async () => {
    await db.execute(
      sql`TRUNCATE tenders.participation_lot, tenders.participation, tenders.tender, notifications.notification CASCADE`,
    );
    await db.execute(
      sql`UPDATE tenders.sync_state SET cursor = NULL, started_at = NULL, finished_at = NULL, last_error = NULL`,
    );
    const feed = createFakeTenderFeed();
    let minute = 0;
    for (const ocid of [...Object.values(MATCHING), ...Object.values(NOT_MATCHING)]) {
      minute += 1;
      feed.put(ocid, loadFixture(ocid), `2026-12-18T10:${String(minute).padStart(2, "0")}:00Z`);
    }
    await runTenderSync(db, worker, { feed, ourIdno: null, now: () => NOW });
  });

  it("lists open suggestions with tab counts, and searches", async () => {
    const list = await listTenders(db, manager, {}, deps);
    expect(list.rows.map((r) => r.ocid)).toEqual([MATCHING.openMaintenance]);
    expect(list.counts).toMatchObject({ suggestions: 1, participating: 0, declined: 0 });
    expect(list.counts.closed).toBe(6);
    const closed = await listTenders(db, manager, { tab: "closed", q: "ascensoar" }, deps);
    expect(closed.rows.length).toBeGreaterThan(0);
    expect(closed.rows.every((r) => r.decision === "suggested")).toBe(true);
    const detail = await getTender(db, manager, { id: list.rows[0]!.id }, deps);
    expect(detail.open).toBe(true);
    expect(detail.participation).toBeNull();
    expect(detail.platforms).toEqual(["achizitii.md", "Other"]);
    expect(detail.documents.every((d) => d.url.startsWith("https://"))).toBe(true);
  });

  it("checks each permission", async () => {
    const id = await idOf(MATCHING.openMaintenance);
    await expect(listTenders(db, technician, {}, deps)).rejects.toBeInstanceOf(Forbidden);
    await expect(getTender(db, technician, { id }, deps)).rejects.toBeInstanceOf(Forbidden);
    await expect(
      decideTender(db, manager, { id, version: 1, decision: "participate" }, deps),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      saveParticipation(db, manager, { id, version: 1, status: "preparing" }, deps),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(listTenderLeads(db, admin)).rejects.toBeInstanceOf(Forbidden);
    await expect(getTenderSettings(db, buyer)).rejects.toBeInstanceOf(Forbidden);
    await expect(requestTenderSync(db, buyer, deps)).rejects.toBeInstanceOf(Forbidden);
    await expect(
      addTenderRule(db, buyer, { kind: "keyword", value: "lifting" }, deps),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(sendTenderNotices(db, admin, { since: NOW }, deps)).rejects.toBeInstanceOf(
      Forbidden,
    );
  });

  it("participates, fills in the bid, and can't decline once submitted", async () => {
    const id = await idOf(MATCHING.openMaintenance);
    await decideTender(db, buyer, { id, version: 1, decision: "participate", note: "Ours" }, deps);
    const list = await listTenders(db, buyer, { tab: "participating" }, deps);
    expect(list.rows.map((r) => r.id)).toEqual([id]);
    expect(list.counts.suggestions).toBe(0);

    const detail = await getTender(db, buyer, { id }, deps);
    expect(detail.decision).toBe("participate");
    expect(detail.participation).toMatchObject({ status: "preparing", leadUserId: buyer.userId });
    const lotId = detail.lots[0]?.id ?? "-";

    await expect(
      saveParticipation(db, buyer, { id, version: 1, status: "submitted" }, deps),
    ).rejects.toThrow();
    await expect(
      saveParticipation(
        db,
        buyer,
        { id, version: 1, status: "preparing", lots: [{ lotId: "nope", priceBani: 1n }] },
        deps,
      ),
    ).rejects.toMatchObject({ code: "tender_unknown_lot" });
    await expect(
      saveParticipation(
        db,
        buyer,
        { id, version: 1, status: "preparing", leadUserId: manager.userId },
        deps,
      ),
    ).rejects.toMatchObject({ code: "tender_lead_no_access" });

    await saveParticipation(
      db,
      buyer,
      {
        id,
        version: 1,
        status: "submitted",
        submittedAt: "2026-12-19T08:00:00Z",
        leadUserId: otherBuyerId,
        platform: "achizitii.md",
        guaranteeBani: 150_000n,
        lots: [{ lotId, priceBani: 9_990_000n, vatIncluded: true }],
      },
      deps,
    );
    const saved = await getTender(db, buyer, { id }, deps);
    expect(saved.participation).toMatchObject({
      status: "submitted",
      leadUserId: otherBuyerId,
      platform: "achizitii.md",
      guaranteeBani: 150_000n,
      version: 2,
    });
    expect(saved.participation!.lots).toEqual([
      expect.objectContaining({ lotId, priceBani: 9_990_000n, vatIncluded: true }),
    ]);
    await expect(
      saveParticipation(db, buyer, { id, version: 1, status: "withdrawn" }, deps),
    ).rejects.toMatchObject({ code: "stale_participation" });

    // The lead leaves: the participation can still be saved with them, not set to them anew.
    await db.execute(
      sql`UPDATE identity."user" SET deactivated_at = now() WHERE id = ${otherBuyerId}`,
    );
    await saveParticipation(
      db,
      buyer,
      {
        id,
        version: 2,
        status: "submitted",
        submittedAt: "2026-12-19T08:00:00Z",
        leadUserId: otherBuyerId,
        notes: "Lead left",
      },
      deps,
    );
    expect((await getTender(db, buyer, { id }, deps)).participation).toMatchObject({
      leadUserId: otherBuyerId,
      notes: "Lead left",
      version: 3,
    });

    await expect(
      decideTender(
        db,
        buyer,
        { id, version: saved.version, decision: "declined", reason: "price" },
        deps,
      ),
    ).rejects.toMatchObject({ code: "tender_already_submitted" });
    expect(await audit(id)).toEqual([
      "tenders.tender.participate",
      "tenders.participation.saved",
      "tenders.participation.saved",
    ]);
    // The lead who left is no longer offered.
    const leads = (await listTenderLeads(db, buyer)).map((l) => l.id);
    expect(leads).toContain(buyer.userId);
    expect(leads).not.toContain(otherBuyerId);
  });

  it("declines with a reason, and undoes it", async () => {
    const id = await idOf(MATCHING.openMaintenance);
    await expect(
      decideTender(db, buyer, { id, version: 1, decision: "declined" } as never, deps),
    ).rejects.toThrow();
    await decideTender(
      db,
      buyer,
      { id, version: 1, decision: "declined", reason: "too_far", note: "Bălți" },
      deps,
    );
    await expect(
      decideTender(db, buyer, { id, version: 1, decision: "suggested" }, deps),
    ).rejects.toMatchObject({ code: "stale_tender" });
    expect((await listTenders(db, buyer, { tab: "declined" }, deps)).rows).toHaveLength(1);
    await decideTender(db, buyer, { id, version: 2, decision: "suggested" }, deps);
    const back = await getTender(db, buyer, { id }, deps);
    expect(back).toMatchObject({ decision: "suggested", declineReason: null, decidedBy: null });
    expect(await audit(id)).toEqual(["tenders.tender.declined", "tenders.tender.undecided"]);
  });

  it("keeps settings and rules, audited", async () => {
    const before = await getTenderSettings(db, admin);
    expect(before.setting).toMatchObject({ lookbackDays: 90 });
    expect(before.sync.lastOkAt).not.toBeNull();
    const version = before.setting.version;
    await updateTenderSettings(
      db,
      admin,
      { version, lookbackDays: 30, platforms: ["achizitii.md", "e-licitatie", "e-licitatie"] },
      deps,
    );
    await expect(
      updateTenderSettings(db, admin, { version, lookbackDays: 30, platforms: ["x"] }, deps),
    ).rejects.toMatchObject({ code: "stale_tender_settings" });
    await expect(addTenderRule(db, admin, { kind: "cpv", value: "lift" }, deps)).rejects.toThrow();
    const { id } = await addTenderRule(db, admin, { kind: "keyword", value: "ascensorist*" }, deps);
    await setTenderRuleActive(db, admin, { id, active: false });
    const after = await getTenderSettings(db, admin);
    expect(after.setting).toMatchObject({
      lookbackDays: 30,
      platforms: ["achizitii.md", "e-licitatie"],
    });
    expect(after.rules.find((r) => r.id === id)).toMatchObject({ active: false });
    const again = await addTenderRule(db, admin, { kind: "keyword", value: "ASCENSORIST*" }, deps);
    expect(again.id).toBe(id);
    expect((await getTenderSettings(db, admin)).rules.find((r) => r.id === id)?.active).toBe(true);
    expect(await audit(id)).toEqual([
      "tenders.rule.added",
      "tenders.rule.switched_off",
      "tenders.rule.added",
    ]);
    expect(await audit("1")).toContain("tenders.settings.updated");
  });

  it("Run Now queues the worker, once at a time", async () => {
    await requestTenderSync(db, admin, deps);
    const events = (
      await db.execute<{ event_type: string }>(
        sql`SELECT event_type FROM platform.outbox WHERE aggregate_id = 'mtender'`,
      )
    ).rows.map((r) => r.event_type);
    expect(events).toContain(TENDERS_SYNC_REQUESTED);
    await db.execute(
      sql`UPDATE tenders.sync_state SET started_at = ${NOW.toISOString()}, finished_at = NULL`,
    );
    expect((await getTenderSettings(db, admin, deps)).running).toBe(true);
    await expect(requestTenderSync(db, admin, deps)).rejects.toMatchObject({
      code: "tenders_sync_running",
    });
    const later = { now: () => new Date(NOW.getTime() + 3 * 3_600_000) };
    expect((await getTenderSettings(db, admin, later)).running).toBe(false);
  });

  it("tells deciders about new suggestions and the lead about deadlines", async () => {
    const since = new Date(NOW.getTime() - 60_000);
    const first = await sendTenderNotices(db, worker, { since }, deps);
    expect(first.suggestions).toBe(1);
    expect(await inbox(buyer.userId)).toEqual([
      expect.objectContaining({ template: "tenders.suggestions.new", data: { count: 1 } }),
    ]);

    const id = await idOf(MATCHING.openMaintenance);
    await decideTender(db, buyer, { id, version: 1, decision: "participate" }, deps);
    const { bidDeadline } = await getTender(db, buyer, { id }, deps);
    const dayBefore = new Date(bidDeadline!.getTime() - 86_400_000 - 3_600_000);
    const later = await sendTenderNotices(
      db,
      worker,
      { since: dayBefore },
      { now: () => dayBefore },
    );
    expect(later.reminders).toBe(1);
    // Once only: a retried run the same day sends nothing more.
    expect(
      (await sendTenderNotices(db, worker, { since: dayBefore }, { now: () => dayBefore }))
        .reminders,
    ).toBe(0);
    expect(
      (await inbox(buyer.userId)).filter((n) => n.template === "tenders.deadline.soon"),
    ).toHaveLength(1);
    expect((await inbox(buyer.userId)).map((n) => n.template)).toContain("tenders.deadline.soon");
    expect((await inbox(otherBuyerId)).map((n) => n.template)).not.toContain(
      "tenders.deadline.soon",
    );
  });
});
