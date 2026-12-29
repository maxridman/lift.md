import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { recordPayment } from "../../src/modules/billing";
import { syncCatalog } from "../../src/modules/identity";
import { getStartFigures, refreshReports, requestRefresh } from "../../src/modules/reporting";
import { createLead } from "../../src/modules/sales";
import {
  PERMISSION_CODES,
  type PermissionCode,
  systemActor,
  type UserActor,
} from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { approvedOffer, submittedOffer } from "../factories/sales";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/* M7 phase 4 (ADR-060): the overview, card by card behind the source permissions. */
describeWithDb("management overview", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  const worker = systemActor("worker:reporting.refresh", ["reporting.refresh"], {
    requestId: newId(),
  });
  const now = new Date("2026-12-13T08:00:00Z");
  const deps = { now: () => now };

  const reader = (permissions: PermissionCode[]): UserActor => ({
    ...admin,
    role: "management",
    permissions: new Set(permissions),
    requestId: newId(),
  });

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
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

  it("serves any signed-in person, but refreshing needs its permission", async () => {
    await expect(getStartFigures(db, reader([]))).rejects.toBeInstanceOf(Forbidden);
    const nobody = await getStartFigures(db, reader(["identity.self.manage"]), deps);
    expect(nobody).toMatchObject({
      counts: {},
      problems: [],
      bankToReviewBani: null,
      debtors: null,
      creditors: { credits: null, supplierOrders: null, lastMonthSpending: null },
      idle: null,
      projects: null,
      accounting: null,
      sales: null,
      forecast: null,
    });
    await expect(requestRefresh(db, reader(["reporting.overview.read"]))).rejects.toBeInstanceOf(
      Forbidden,
    );
  });

  describe("with data", () => {
    let clientId: string;
    let grossBani: bigint;

    beforeAll(async () => {
      const offer = await approvedOffer(
        db,
        { admin, seller: admin, approver: admin },
        { n: 1, now },
      );
      clientId = offer.clientId;
      grossBani = offer.grossBani;
      await createLead(
        db,
        admin,
        { title: "Overview lead", prospectName: "P", prospectPhone: "069000000", source: "phone" },
        deps,
      );
      await recordPayment(
        db,
        admin,
        {
          clientId,
          receivedOn: "2026-12-10",
          amountBani: 50_000n,
          method: "cash",
          allocate: "none",
        },
        deps,
      );
    });

    it("shows money as of the last refresh, and nothing before it", async () => {
      const before = await getStartFigures(db, admin, deps);
      expect(before.today).toBe("2026-12-13");
      expect(before.creditors.credits).toEqual({ totalBani: 0n, clients: [] });

      await refreshReports(db, worker, { trigger: "manual" });
      const after = await getStartFigures(db, admin, deps);
      expect(after.creditors.credits).toEqual({
        totalBani: 50_000n,
        clients: [{ clientId, creditBani: 50_000n, clientName: "Sales Client 1 SRL" }],
      });
      expect(after.debtors).toMatchObject({ overdueBani: 0n, overdueClients: 0, clients: [] });
      expect(after.sales?.leadsSince).toBe("2026-11-14");
      expect(after.sales?.leadsBySource.reduce((n, r) => n + r.n, 0)).toBe(2);
      expect(after.sales?.pipeline).toEqual(
        expect.arrayContaining([{ stage: "lead", n: 1, estimatedBani: 0n }]),
      );
      // The won contract's advance falls due on signing, which hasn't happened.
      expect(after.forecast?.unscheduledMilestonesBani).toBe(grossBani);
      expect(after.forecast?.months.map((m) => m.month)).toEqual([
        "2026-12-01",
        "2027-01-01",
        "2027-02-01",
      ]);
      expect(after.accounting).toMatchObject({ currentMonth: "2026-12-01", lastClosedMonth: null });
      expect(after.idle).toMatchObject({ open: 0, affectingFee: 0, daysStopped: 0 });
      expect(after.projects).toEqual([]);
      expect(after.creditors.supplierOrders).toEqual([]);
      expect(after.creditors.lastMonthSpending).toEqual({ month: "2026-11-01", byCategory: [] });
    });

    it("shows a card only with its source permission", async () => {
      const salesOnly = await getStartFigures(
        db,
        reader(["identity.self.manage", "reporting.overview.read", "sales.read"]),
        deps,
      );
      expect(salesOnly.sales).not.toBeNull();
      expect(salesOnly).toMatchObject({
        problems: [],
        debtors: null,
        creditors: { credits: null, supplierOrders: null, lastMonthSpending: null },
        idle: null,
        projects: null,
        accounting: null,
        forecast: null,
      });
      // The forecast mixes billing, bank and contract money: it needs all three.
      const noBank = await getStartFigures(
        db,
        reader([
          "identity.self.manage",
          "reporting.overview.read",
          "billing.read",
          "sales.contract.read",
        ]),
        deps,
      );
      expect(noBank.forecast).toBeNull();
      expect(noBank.debtors).not.toBeNull();
    });

    it("keeps the forecast and what the company owes with management", async () => {
      const sources: PermissionCode[] = [
        "identity.self.manage",
        "billing.read",
        "bank.read",
        "procurement.read",
        "sales.contract.read",
      ];
      const accountant = await getStartFigures(db, reader(sources), deps);
      expect(accountant.debtors).not.toBeNull();
      expect(accountant.accounting).not.toBeNull();
      expect(accountant.forecast).toBeNull();
      expect(accountant.creditors).toEqual({
        credits: null,
        supplierOrders: null,
        lastMonthSpending: null,
      });
      const manager = await getStartFigures(
        db,
        reader([...sources, "reporting.overview.read"]),
        deps,
      );
      expect(manager.forecast).not.toBeNull();
      expect(manager.creditors.credits).not.toBeNull();
    });

    it("counts problems live, only those the reader can open", async () => {
      const before = await getStartFigures(db, admin, deps);
      expect(before.problems.map((p) => p.key)).not.toContain("offersAwaitingApproval");
      await submittedOffer(db, { admin, seller: admin }, { n: 2, now });

      const after = await getStartFigures(db, admin, deps);
      expect(after.problems).toContainEqual({ key: "offersAwaitingApproval", n: 1 });
      const seller = await getStartFigures(
        db,
        reader(["identity.self.manage", "reporting.overview.read", "sales.read", "sales.write"]),
        deps,
      );
      expect(seller.problems).toEqual([]);
    });
  });

  it("queues a manual refresh, audited, but not within a minute of the last run or request", async () => {
    const outbox = async () =>
      (
        await db.execute<{ n: number }>(sql`
          SELECT count(*)::int AS n FROM platform.outbox
           WHERE event_type = 'reporting.refresh_requested.v1'`)
      ).rows[0]!.n;
    const audits = async () =>
      (
        await db.execute<{ n: number }>(sql`
          SELECT count(*)::int AS n FROM audit.audit_log WHERE action = 'reporting.refresh.request'`)
      ).rows[0]!.n;
    await refreshReports(db, worker, { trigger: "manual" });
    const manager = reader([
      "identity.self.manage",
      "reporting.overview.read",
      "reporting.refresh",
    ]);

    // Just refreshed: nothing queued.
    expect(await requestRefresh(db, manager)).toMatchObject({ status: "recent" });
    expect([await outbox(), await audits()]).toEqual([0, 0]);

    // Two minutes later: queued once; a second click right after is not.
    await db.execute(
      sql`UPDATE reporting.refresh_run SET started_at = started_at - interval '2 minutes'`,
    );
    expect(await requestRefresh(db, manager)).toEqual({ status: "queued" });
    const again = await requestRefresh(db, manager);
    expect(again).toMatchObject({ status: "recent" });
    expect(again.status === "recent" && again.retryAfterSeconds).toBeGreaterThan(50);
    expect([await outbox(), await audits()]).toEqual([1, 1]);
  });
});
