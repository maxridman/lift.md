import { createHash } from "node:crypto";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createFakeStorage } from "../../src/integrations/s3/fake";
import { isLockedFrom } from "../../src/modules/billing";
import { beginUpload, completeUpload, scanFile, verifyUpload } from "../../src/modules/documents";
import {
  createBuilding,
  createClient,
  createElevator,
  describeElevators,
} from "../../src/modules/register";
import {
  addServiceLogEntry,
  approveSparePart,
  confirmIdlePeriod,
  endIdlePeriod,
  getBillingInputs,
  getElevatorHistory,
  getMonthOpenItems,
  getOpenIdlePeriod,
  listIdlePeriodsInMonth,
  listOngoingIdlePeriods,
  listReportedIdlePeriods,
  listRequestedParts,
  listUnpricedParts,
  priceSparePart,
  recordIdlePeriod,
  recordSparePart,
  rejectIdlePeriod,
  rejectSparePart,
  replaceIdlePeriod,
  SERVICING_MEDIA,
  setIdleBillingExclusion,
} from "../../src/modules/servicing";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * M2 phase 2 (plan row 2): idle periods, spare parts and the service log.
 * No overlapping idle periods and one open period per elevator; confirming
 * needs its own permission; approval needs a price; closed months refuse
 * changes; only confirmed fee-affecting periods and approved billable parts
 * reach billing; the history merges and pages.
 */
describeWithDb("servicing records", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let head: UserActor;
  let technician: UserActor;
  const deps = { periodLock: { isLockedFrom }, now: () => new Date("2026-06-15T09:00:00Z") };
  // A technician reports only past days: stops later in the year are reported from December.
  const december = { ...deps, now: () => new Date("2026-12-01T09:00:00Z") };

  function actor(userId: string, role: string, permissions: readonly PermissionCode[]): UserActor {
    return { kind: "user", userId, role, permissions: new Set(permissions), requestId: newId() };
  }

  async function elevator(): Promise<string> {
    const { id: clientId } = await createClient(db, head, {
      legalName: `Asociația ${newId().slice(-6)}`,
      legalAddress: "str. Ismail 5, Chișinău",
    });
    const { id: buildingId } = await createBuilding(db, head, {
      clientId,
      type: "residential",
      addressLine: "str. Ismail 5",
    });
    return (await createElevator(db, head, { buildingId })).id;
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    head = actor(await createUser(db, { role: "servicing" }), "servicing", PERMISSION_CODES);
    technician = actor(await createUser(db, { role: "technician" }), "technician", [
      "servicing.read",
      "servicing.idle.write",
      "servicing.parts.write",
      "servicing.log.write",
    ]);
    // A closed month far in the past: everything up to 2024-03 is locked.
    await db.execute(sql`
      INSERT INTO billing.billing_period (month, status, closed_at, closed_by)
      VALUES ('2024-03-01', 'closed', now(), ${head.userId})`);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("refuses overlapping idle periods and a second open one; ending frees the elevator", async () => {
    const id = await elevator();
    const { id: first } = await recordIdlePeriod(
      db,
      technician,
      { elevatorId: id, from: "2026-05-03", reason: "breakdown", note: "Ușa nu se închide" },
      deps,
    );
    await expect(
      recordIdlePeriod(
        db,
        technician,
        { elevatorId: id, from: "2026-05-10", reason: "other" },
        deps,
      ),
    ).rejects.toMatchObject({ code: "idle_already_open" });
    await expect(
      endIdlePeriod(db, technician, { idlePeriodId: first, returnedOn: "2026-05-03" }, deps),
    ).rejects.toMatchObject({ code: "validation" });
    await endIdlePeriod(db, technician, { idlePeriodId: first, returnedOn: "2026-05-08" }, deps);
    await expect(
      recordIdlePeriod(
        db,
        technician,
        { elevatorId: id, from: "2026-05-05", until: "2026-05-06", reason: "other" },
        deps,
      ),
    ).rejects.toMatchObject({ code: "idle_overlap" });
    // Adjacent is fine: [05-03, 05-08) and [05-08, 05-09).
    await recordIdlePeriod(
      db,
      technician,
      { elevatorId: id, from: "2026-05-08", until: "2026-05-09", reason: "inspection" },
      deps,
    );
    const { rows } = await db.execute<{ n: string }>(
      sql`SELECT count(*) AS n FROM audit.audit_log WHERE entity_id = ${first}`,
    );
    expect(Number(rows[0]!.n)).toBe(2);
  });

  it("lets the technician end a confirmed stop, never on a day still to come", async () => {
    const id = await elevator();
    const { id: stop } = await recordIdlePeriod(
      db,
      technician,
      { elevatorId: id, from: "2026-06-01", reason: "breakdown" },
      deps,
    );
    await confirmIdlePeriod(db, head, { idlePeriodId: stop }, deps);
    // deps.now is 2026-06-15 (Chisinau): tomorrow is refused, for a start too.
    await expect(
      recordIdlePeriod(
        db,
        technician,
        { elevatorId: await elevator(), from: "2026-06-16", reason: "breakdown" },
        deps,
      ),
    ).rejects.toMatchObject({ code: "validation" });
    await expect(
      endIdlePeriod(db, technician, { idlePeriodId: stop, returnedOn: "2026-06-16" }, deps),
    ).rejects.toMatchObject({ code: "validation" });
    await endIdlePeriod(db, technician, { idlePeriodId: stop, returnedOn: "2026-06-15" }, deps);
    const { rows } = await db.execute<{ until: string; status: string }>(
      sql`SELECT upper(period)::text AS until, status FROM servicing.idle_period WHERE id = ${stop}`,
    );
    expect(rows[0]).toEqual({ until: "2026-06-15", status: "confirmed" });
  });

  it("moves a planned return date forward to an earlier back-in-service day (revise_2)", async () => {
    const id = await elevator();
    // deps.now is 2026-06-15: the head of servicing planned the return for the 20th.
    const { id: stop } = await recordIdlePeriod(
      db,
      head,
      { elevatorId: id, from: "2026-06-10", until: "2026-06-20", reason: "breakdown" },
      deps,
    );
    // Back in service on or after the planned day is not an earlier return.
    await expect(
      endIdlePeriod(db, head, { idlePeriodId: stop, returnedOn: "2026-06-20" }, deps),
    ).rejects.toMatchObject({ code: "validation" });
    await endIdlePeriod(db, technician, { idlePeriodId: stop, returnedOn: "2026-06-15" }, deps);
    const { rows } = await db.execute<{ until: string }>(
      sql`SELECT upper(period)::text AS until FROM servicing.idle_period WHERE id = ${stop}`,
    );
    expect(rows[0]).toEqual({ until: "2026-06-15" });
    // The return day has come: the stop is over and has nothing left to end.
    await expect(
      endIdlePeriod(db, technician, { idlePeriodId: stop, returnedOn: "2026-06-14" }, deps),
    ).rejects.toMatchObject({ code: "idle_already_ended" });
  });

  it("confirms only with servicing.idle.confirm; rejecting or replacing frees the dates", async () => {
    const id = await elevator();
    const { id: wrong } = await recordIdlePeriod(
      db,
      technician,
      { elevatorId: id, from: "2026-04-01", until: "2026-04-11", reason: "breakdown" },
      deps,
    );
    await expect(
      confirmIdlePeriod(db, technician, { idlePeriodId: wrong }, deps),
    ).rejects.toMatchObject({ code: "forbidden" });
    const { id: right } = await replaceIdlePeriod(
      db,
      head,
      {
        idlePeriodId: wrong,
        reason: "Wrong dates",
        replacement: { from: "2026-04-02", until: "2026-04-12", reason: "awaiting_parts" },
      },
      deps,
    );
    await confirmIdlePeriod(db, head, { idlePeriodId: right }, deps);
    await expect(
      endIdlePeriod(db, technician, { idlePeriodId: right, returnedOn: "2026-04-10" }, deps),
    ).rejects.toMatchObject({ code: "idle_already_ended" });
    await expect(confirmIdlePeriod(db, head, { idlePeriodId: right }, deps)).rejects.toMatchObject({
      code: "idle_not_reported",
    });
    const { id: other } = await recordIdlePeriod(
      db,
      technician,
      { elevatorId: id, from: "2026-04-20", until: "2026-04-21", reason: "other" },
      deps,
    );
    await rejectIdlePeriod(db, head, { idlePeriodId: other, reason: "Not idle" }, deps);
    await recordIdlePeriod(
      db,
      technician,
      { elevatorId: id, from: "2026-04-20", until: "2026-04-22", reason: "other" },
      deps,
    );
  });

  it("refuses idle changes in a closed month and fails closed without the lock", async () => {
    const id = await elevator();
    await expect(
      recordIdlePeriod(
        db,
        technician,
        { elevatorId: id, from: "2024-03-20", reason: "other" },
        deps,
      ),
    ).rejects.toMatchObject({ code: "period_locked" });
    await expect(
      recordIdlePeriod(db, technician, { elevatorId: id, from: "2026-03-20", reason: "other" }),
    ).rejects.toThrow(/periodLock/);
    await expect(
      recordIdlePeriod(
        db,
        technician,
        { elevatorId: newId(), from: "2026-03-20", reason: "other" },
        deps,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("approves a part with or without a price; the accountant prices it later; a part from a closed month bills in the current month", async () => {
    // CRM revision 1, remark 2 (ADR-074): approval no longer needs a price.
    const accountant = actor(await createUser(db, { role: "accounting" }), "accounting", [
      "servicing.read",
      "billing.read",
      "billing.statement.generate",
    ]);
    const id = await elevator();
    const { id: part } = await recordSparePart(
      db,
      technician,
      { elevatorId: id, installedOn: "2026-06-03", partName: "Contactor", quantity: "1" },
      deps,
    );
    await expect(
      approveSparePart(db, technician, { sparePartId: part, unitPriceBani: 45_000 }, deps),
    ).rejects.toMatchObject({ code: "forbidden" });
    // A typo can't overflow a statement: one line stays within 10 million lei.
    await expect(
      approveSparePart(db, head, { sparePartId: part, unitPriceBani: 1_000_000_001 }, deps),
    ).rejects.toMatchObject({ code: "line_too_large" });
    expect(
      await approveSparePart(db, head, { sparePartId: part, unitPriceBani: 45_000 }, deps),
    ).toEqual({ billInMonth: null });
    await expect(
      priceSparePart(db, accountant, { sparePartId: part, unitPriceBani: 1 }, deps),
    ).rejects.toMatchObject({ code: "part_already_priced" });

    const { id: late } = await recordSparePart(
      db,
      technician,
      {
        elevatorId: id,
        installedOn: "2024-03-10",
        partName: "Buton",
        quantity: "2",
        unitPriceBani: 1_000,
      },
      deps,
    );
    // The technician's price was dropped (prices come from someone who may see
    // them), so it is approved unpriced: nothing bills and no lock is checked yet.
    expect(await approveSparePart(db, head, { sparePartId: late }, deps)).toEqual({
      billInMonth: null,
    });
    const open = async () =>
      (await getBillingInputs(db, accountant, { month: "2026-06", elevatorIds: [id] })).parts;
    expect((await open()).map((p) => p.partName)).toEqual(["Contactor"]);
    const items = await getMonthOpenItems(db, accountant, { month: "2026-06" });
    expect(items.unpricedParts).toBeGreaterThanOrEqual(1);
    expect((await listUnpricedParts(db, accountant)).map((p) => p.id)).toContain(late);

    await expect(
      priceSparePart(db, technician, { sparePartId: late, unitPriceBani: 1_000 }, deps),
    ).rejects.toMatchObject({ code: "forbidden" });
    // Its install month is closed: it bills in the current month.
    expect(
      await priceSparePart(db, accountant, { sparePartId: late, unitPriceBani: 1_000 }, deps),
    ).toEqual({ billInMonth: "2026-06-01" });
    expect((await open()).map((p) => p.partName).sort()).toEqual(["Buton", "Contactor"]);
    expect((await listUnpricedParts(db, accountant)).map((p) => p.id)).not.toContain(late);

    const { id: refused } = await recordSparePart(
      db,
      technician,
      { elevatorId: id, installedOn: "2026-06-04", partName: "Rolă", quantity: "0.5", unit: "m" },
      deps,
    );
    await rejectSparePart(db, head, { sparePartId: refused, reason: "Under warranty" }, deps);
    await expect(
      priceSparePart(db, accountant, { sparePartId: refused, unitPriceBani: 5 }, deps),
    ).rejects.toMatchObject({ code: "part_not_approved" });
    const { rows } = await db.execute<{ n: string }>(
      sql`SELECT count(*) AS n FROM platform.outbox WHERE event_type = 'servicing.spare_part.approved.v1'`,
    );
    expect(Number(rows[0]!.n)).toBe(2);
    const { rows: audit } = await db.execute<{ n: string }>(
      sql`SELECT count(*) AS n FROM audit.audit_log WHERE entity_id = ${late} AND action = 'servicing.part.price'`,
    );
    expect(Number(audit[0]!.n)).toBe(1);
  });

  it("lets the head of servicing put a confirmed stop back in service with a note (Stopped Now)", async () => {
    const id = await elevator();
    const { id: stop } = await recordIdlePeriod(
      db,
      technician,
      { elevatorId: id, from: "2026-10-02", reason: "breakdown" },
      december,
    );
    await confirmIdlePeriod(db, head, { idlePeriodId: stop }, deps);
    // Before 2026-10-06 (deps.now is 2026-06-15) the technician can't name that
    // day yet (Max 2026-12-14); the head of servicing can.
    await expect(
      endIdlePeriod(db, technician, { idlePeriodId: stop, returnedOn: "2026-10-06" }, deps),
    ).rejects.toMatchObject({ status: 422 });
    await endIdlePeriod(
      db,
      head,
      { idlePeriodId: stop, returnedOn: "2026-10-06", note: "Contactor replaced" },
      deps,
    );
    const { rows } = await db.execute<{ until: string; reason: string | null }>(sql`
      SELECT upper(p.period)::text AS until, a.reason
        FROM servicing.idle_period p
        JOIN audit.audit_log a ON a.entity_id = p.id::text AND a.action = 'servicing.idle.end'
       WHERE p.id = ${stop}`);
    expect(rows).toEqual([{ until: "2026-10-06", reason: "Contactor replaced" }]);
    const { rows: events } = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM platform.outbox
       WHERE event_type = 'servicing.idle_period.changed.v1' AND aggregate_id = ${stop}`);
    expect(events[0]!.n).toBe(1);
  });

  it("lets the head of servicing switch a stop in or out of billing (CRM revision 1, remark 6)", async () => {
    const id = await elevator();
    const { id: stop } = await recordIdlePeriod(
      db,
      technician,
      { elevatorId: id, from: "2026-09-02", until: "2026-09-05", reason: "breakdown" },
      december,
    );
    await confirmIdlePeriod(db, head, { idlePeriodId: stop }, deps);
    const days = async () =>
      (await getBillingInputs(db, head, { month: "2026-09", elevatorIds: [id] })).idlePeriods
        .length;
    expect(await days()).toBe(1);

    await expect(
      setIdleBillingExclusion(db, technician, { idlePeriodId: stop, excluded: false }, deps),
    ).rejects.toMatchObject({ code: "forbidden" });
    await setIdleBillingExclusion(db, head, { idlePeriodId: stop, excluded: false }, deps);
    expect(await days()).toBe(0);
    // Setting it to what it already is changes nothing and writes no audit row.
    await setIdleBillingExclusion(db, head, { idlePeriodId: stop, excluded: false }, deps);
    await setIdleBillingExclusion(db, head, { idlePeriodId: stop, excluded: true }, deps);
    expect(await days()).toBe(1);

    const { rows } = await db.execute<{ n: string; events: string }>(sql`
      SELECT (SELECT count(*) FROM audit.audit_log
               WHERE entity_id = ${stop} AND action = 'servicing.idle.billing') AS n,
             (SELECT count(*) FROM platform.outbox
               WHERE aggregate_id = ${stop} AND event_type = 'servicing.idle_period.changed.v1') AS events`);
    expect(Number(rows[0]!.n)).toBe(2);
    expect(Number(rows[0]!.events)).toBe(2);

    // A rejected stop has nothing to switch.
    const old = await elevator();
    const { id: closed } = await recordIdlePeriod(
      db,
      technician,
      { elevatorId: old, from: "2026-09-10", until: "2026-09-11", reason: "other" },
      december,
    );
    await rejectIdlePeriod(db, head, { idlePeriodId: closed, reason: "Greșit" }, deps);
    await expect(
      setIdleBillingExclusion(db, head, { idlePeriodId: closed, excluded: false }, deps),
    ).rejects.toMatchObject({ code: "idle_rejected" });
  });

  it("lists the month's live stops for the Elevator Board, rejected ones left out (ADR-077)", async () => {
    const id = await elevator();
    const before = await recordIdlePeriod(
      db,
      technician,
      { elevatorId: id, from: "2026-08-25", until: "2026-09-03", reason: "breakdown" },
      december,
    );
    const open = await recordIdlePeriod(
      db,
      technician,
      { elevatorId: id, from: "2026-09-20", reason: "power_outage" },
      december,
    );
    const wrong = await recordIdlePeriod(
      db,
      technician,
      { elevatorId: id, from: "2026-09-10", until: "2026-09-12", reason: "other" },
      december,
    );
    await rejectIdlePeriod(db, head, { idlePeriodId: wrong.id, reason: "Not stopped" }, december);
    const other = await elevator();
    await recordIdlePeriod(
      db,
      technician,
      { elevatorId: other, from: "2026-10-01", until: "2026-10-03", reason: "breakdown" },
      december,
    );
    const month = await listIdlePeriodsInMonth(db, head, { month: "2026-09" });
    expect(month.some((r) => r.elevatorId === other)).toBe(false);
    const rows = month.filter((r) => r.elevatorId === id);
    expect(rows.map((r) => [r.id, r.from, r.until, r.status])).toEqual([
      [before.id, "2026-08-25", "2026-09-03", "reported"],
      [open.id, "2026-09-20", null, "reported"],
    ]);
    expect(rows[1]).toMatchObject({ reason: "power_outage", affectsFee: false });
    await expect(
      listIdlePeriodsInMonth(db, actor(newId(), "none", []), { month: "2026-09" }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("excludes a broken elevator's days by default and keeps other stops billed (ADR-077)", async () => {
    const broken = await elevator();
    const noPower = await elevator();
    const chosen = await elevator();
    const a = await recordIdlePeriod(
      db,
      technician,
      { elevatorId: broken, from: "2026-06-10", reason: "breakdown" },
      deps,
    );
    const b = await recordIdlePeriod(
      db,
      technician,
      { elevatorId: noPower, from: "2026-06-10", reason: "power_outage" },
      deps,
    );
    const c = await recordIdlePeriod(
      db,
      technician,
      { elevatorId: chosen, from: "2026-06-10", reason: "power_outage", affectsFee: true },
      deps,
    );
    const fee = new Map((await listReportedIdlePeriods(db, head)).map((q) => [q.id, q.affectsFee]));
    expect(fee.get(a.id)).toBe(true);
    expect(fee.get(b.id)).toBe(false);
    expect(fee.get(c.id)).toBe(true);

    // A correction keeps the billing choice while the kind stays, and takes the
    // new kind's default when it changes.
    await setIdleBillingExclusion(db, head, { idlePeriodId: a.id, excluded: false }, deps);
    const same = await replaceIdlePeriod(
      db,
      head,
      {
        idlePeriodId: a.id,
        reason: "Waiting for a part, not a new fault",
        replacement: { from: "2026-06-10", reason: "awaiting_parts" },
      },
      deps,
    );
    const changed = await replaceIdlePeriod(
      db,
      head,
      {
        idlePeriodId: b.id,
        reason: "It was a breakdown",
        replacement: { from: "2026-06-10", reason: "breakdown" },
      },
      deps,
    );
    const after = new Map(
      (await listReportedIdlePeriods(db, head)).map((q) => [q.id, q.affectsFee]),
    );
    expect(after.get(same.id)).toBe(false);
    expect(after.get(changed.id)).toBe(true);
  });

  it("gives billing only confirmed fee-affecting periods and approved billable parts of the month", async () => {
    const id = await elevator();
    const reported = await recordIdlePeriod(
      db,
      technician,
      { elevatorId: id, from: "2026-07-01", until: "2026-07-03", reason: "other" },
      december,
    );
    const confirmed = await recordIdlePeriod(
      db,
      technician,
      { elevatorId: id, from: "2026-07-05", until: "2026-08-04", reason: "breakdown" },
      december,
    );
    await confirmIdlePeriod(db, head, { idlePeriodId: confirmed.id }, deps);
    const free = await recordIdlePeriod(
      db,
      technician,
      {
        elevatorId: id,
        from: "2026-07-20",
        until: "2026-07-21",
        reason: "client_request",
        affectsFee: false,
      },
      december,
    ).catch(() => null);
    expect(free).toBeNull(); // overlaps the confirmed one
    const warranty = await recordSparePart(
      db,
      technician,
      {
        elevatorId: id,
        installedOn: "2026-07-09",
        partName: "Senzor",
        quantity: "1",
        billable: false,
        unitPriceBani: 5,
      },
      deps,
    );
    await approveSparePart(db, head, { sparePartId: warranty.id, unitPriceBani: 5 }, deps);
    const billed = await recordSparePart(
      db,
      technician,
      {
        elevatorId: id,
        installedOn: "2026-07-09",
        partName: "Cablu",
        quantity: "3",
        unit: "m",
        unitPriceBani: 2_000,
      },
      deps,
    );
    await approveSparePart(db, head, { sparePartId: billed.id, unitPriceBani: 2_000 }, deps);
    await expect(
      getBillingInputs(db, technician, { month: "2026-07", elevatorIds: [id] }),
    ).rejects.toMatchObject({ code: "forbidden" });
    const inputs = await getBillingInputs(db, head, { month: "2026-07", elevatorIds: [id] });
    expect(inputs.idlePeriods).toEqual([
      expect.objectContaining({
        id: confirmed.id,
        elevatorId: id,
        from: "2026-07-05",
        until: "2026-08-04",
        reason: "breakdown",
      }),
    ]);
    expect(inputs.parts).toEqual([
      expect.objectContaining({
        id: billed.id,
        quantity: "3.000",
        unit: "m",
        unitPriceBani: 2_000n,
      }),
    ]);
    expect(reported.id).not.toBe(confirmed.id);
    const august = await getBillingInputs(db, head, { month: "2026-08", elevatorIds: [id] });
    expect(august.idlePeriods.map((p) => p.id)).toEqual([confirmed.id]);
    expect(august.parts).toEqual([]);
  });

  it("merges log entries, idle periods and parts into one history, newest first, in pages", async () => {
    const id = await elevator();
    await addServiceLogEntry(db, technician, {
      elevatorId: id,
      kind: "maintenance_visit",
      occurredAt: "2026-02-01T08:00:00Z",
      body: "Revizie lunară",
    });
    await recordIdlePeriod(
      db,
      technician,
      { elevatorId: id, from: "2026-02-03", until: "2026-02-04", reason: "power_outage" },
      deps,
    );
    await recordSparePart(
      db,
      technician,
      { elevatorId: id, installedOn: "2026-02-05", partName: "Siguranță", quantity: "1" },
      deps,
    );
    await addServiceLogEntry(db, technician, {
      elevatorId: id,
      kind: "note",
      occurredAt: "2026-02-06T10:00:00Z",
      body: "Client sunat",
    });
    const first = await getElevatorHistory(db, technician, { elevatorId: id, limit: 3 });
    expect(first.items.map((i) => i.kind)).toEqual(["log", "part", "idle"]);
    expect(first.nextCursor).not.toBeNull();
    const second = await getElevatorHistory(db, technician, {
      elevatorId: id,
      limit: 3,
      cursor: first.nextCursor!,
    });
    expect(second.items.map((i) => i.kind)).toEqual(["log"]);
    expect(second.nextCursor).toBeNull();
    await expect(
      getElevatorHistory(db, actor(technician.userId, "technician", []), { elevatorId: id }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("attaches the author's own uploads to a visit, in order, and nothing else", async () => {
    const id = await elevator();
    const storage = createFakeStorage();
    const upload = async (who: UserActor, name: string) =>
      (
        await beginUpload(
          db,
          who,
          storage,
          { originalName: name, sizeBytes: 10, sha256: "f".repeat(64) },
          SERVICING_MEDIA,
        )
      ).fileId;
    const photo = await upload(technician, "cabina.jpg");
    const video = await upload(technician, "usa.mp4");
    const { id: entryId } = await addServiceLogEntry(db, technician, {
      elevatorId: id,
      kind: "maintenance_visit",
      occurredAt: "2026-02-01T08:00:00Z",
      fileIds: [video, photo],
    });
    const { rows } = await db.execute<{ file_id: string; position: number }>(sql`
      SELECT file_id, position FROM servicing.service_log_file
       WHERE entry_id = ${entryId} ORDER BY position`);
    expect(rows.map((r) => r.file_id)).toEqual([video, photo]);

    // Someone else's upload, an unknown id, or the same file twice is refused, and nothing is written.
    const others = await upload(head, "alt.jpg");
    const before = await db.execute(
      sql`SELECT count(*)::int AS n FROM servicing.service_log_entry`,
    );
    for (const fileIds of [[others], [newId()]]) {
      await expect(
        addServiceLogEntry(db, technician, {
          elevatorId: id,
          kind: "note",
          occurredAt: "2026-02-02T08:00:00Z",
          fileIds,
        }),
      ).rejects.toMatchObject({ code: "not_found" });
    }
    await expect(
      addServiceLogEntry(db, technician, {
        elevatorId: id,
        kind: "note",
        occurredAt: "2026-02-02T08:00:00Z",
        fileIds: [photo, photo],
      }),
    ).rejects.toMatchObject({ name: "ZodError" });
    // A file belongs to one visit only.
    await expect(
      addServiceLogEntry(db, technician, {
        elevatorId: id,
        kind: "note",
        occurredAt: "2026-02-02T08:00:00Z",
        fileIds: [photo],
      }),
    ).rejects.toMatchObject({ code: "file_already_attached" });
    const after = await db.execute(sql`SELECT count(*)::int AS n FROM servicing.service_log_entry`);
    expect(after.rows).toEqual(before.rows);
  });

  it("shows a visit's checked files in the history, and the queues and open period", async () => {
    const id = await elevator();
    const storage = createFakeStorage();
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0,
      1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89,
    ]);
    const hash = createHash("sha256").update(png).digest("hex");
    const start = (name: string) =>
      beginUpload(
        db,
        technician,
        storage,
        { originalName: name, sizeBytes: png.byteLength, sha256: hash },
        SERVICING_MEDIA,
      );
    const checked = await start("cabina.png");
    storage.upload(checked.uploadUrl, png, "image/png");
    await completeUpload(db, technician, { fileId: checked.fileId }, SERVICING_MEDIA);
    const { rows } = await db.execute<{ event_id: string }>(sql`
      SELECT event_id FROM platform.outbox
       WHERE event_type = 'documents.file.uploaded.v1' AND aggregate_id = ${checked.fileId}`);
    expect(
      await verifyUpload(db, storage, { fileId: checked.fileId, eventId: rows[0]!.event_id }),
    ).toBe("verified");
    // The scan that follows (no scanner here, so `skipped`); unscanned files are not listed.
    const { rows: stored } = await db.execute<{ event_id: string }>(sql`
      SELECT event_id FROM platform.outbox
       WHERE event_type = 'documents.file.stored.v1' AND aggregate_id = ${checked.fileId}`);
    await scanFile(db, { storage }, { fileId: checked.fileId, eventId: stored[0]!.event_id });
    const waiting = await start("usa.png");
    await addServiceLogEntry(db, technician, {
      elevatorId: id,
      kind: "maintenance_visit",
      occurredAt: "2026-03-01T08:00:00Z",
      fileIds: [checked.fileId, waiting.fileId],
    });
    const history = await getElevatorHistory(db, technician, { elevatorId: id });
    expect(history.items[0]!.files).toEqual([
      { id: checked.fileId, name: "cabina.png", mimeType: "image/png", sizeBytes: png.byteLength },
    ]);

    expect(await getOpenIdlePeriod(db, technician, { elevatorId: id })).toBeNull();
    const { id: idleId } = await recordIdlePeriod(
      db,
      technician,
      { elevatorId: id, from: "2026-06-10", reason: "breakdown" },
      deps,
    );
    expect(await getOpenIdlePeriod(db, technician, { elevatorId: id })).toMatchObject({
      id: idleId,
      from: "2026-06-10",
      status: "reported",
    });
    expect((await listReportedIdlePeriods(db, head)).map((q) => q.id)).toContain(idleId);
    await confirmIdlePeriod(db, head, { idlePeriodId: idleId }, deps);
    expect((await listReportedIdlePeriods(db, head)).map((q) => q.id)).not.toContain(idleId);
    // Stopped now from its first day on, while it lasts (the overview's link).
    const ongoing = async (today: string) =>
      (await listOngoingIdlePeriods(db, head, { today })).map((q) => q.id);
    expect(await ongoing("2026-06-09")).not.toContain(idleId);
    expect(await ongoing("2026-06-10")).toContain(idleId);

    const { id: partId } = await recordSparePart(
      db,
      head,
      {
        elevatorId: id,
        installedOn: "2026-06-11",
        partName: "Buton",
        quantity: "2",
        unitPriceBani: 15_000n,
      },
      deps,
    );
    const asHead = (await listRequestedParts(db, head)).find((p) => p.id === partId);
    expect(asHead).toMatchObject({ quantity: "2", unitPriceBani: 15_000n });
    const asTech = (await listRequestedParts(db, technician)).find((p) => p.id === partId);
    expect(asTech?.unitPriceBani).toBeNull();

    const [label] = await describeElevators(
      db,
      technician.permissions.has("register.read") ? technician : head,
      { ids: [id] },
    );
    expect(label).toMatchObject({ id, address: expect.stringContaining("str. Ismail 5") });
  });
});
