import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  createBuilding,
  createClient,
  createElevator,
  getElevator,
  listElevatorTable,
  setElevatorLinkUps,
  updateElevator,
} from "../../src/modules/register";
import {
  addServiceLogEntry,
  assignElevators,
  getElevatorHistory,
  getUpsDischarge,
  listUpsDue,
  recordUpsDischarge,
  sendUpsReminders,
} from "../../src/modules/servicing";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/** ADR-118: the dispatcher link and UPS of a lift, and the half-yearly full discharge. */
describeWithDb("elevator dispatcher link and UPS", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let head: UserActor;
  let technician: UserActor;
  let second: UserActor;

  const at = (day: string) => ({ now: () => new Date(`${day}T07:05:00Z`) });
  const actor = (
    userId: string,
    role: string,
    permissions: readonly PermissionCode[],
  ): UserActor => ({
    kind: "user",
    userId,
    role,
    permissions: new Set(permissions),
    requestId: newId(),
  });
  const FIELD = [
    "register.read",
    "register.elevator.link_ups",
    "servicing.read",
    "servicing.log.write",
  ] as const;

  async function lift(ups = true, day = "2026-01-10"): Promise<string> {
    const { id: clientId } = await createClient(db, head, {
      legalName: `Asociația ${newId().slice(-6)}`,
      legalAddress: "str. Ismail 5, Chișinău",
    });
    const { id: buildingId } = await createBuilding(db, head, {
      clientId,
      type: "residential",
      addressLine: "str. Ismail 5",
    });
    const { id } = await createElevator(db, head, { buildingId });
    if (ups) {
      const set = { elevatorId: id, dispatcherLink: "unknown", ups: "yes" } as const;
      await setElevatorLinkUps(db, head, set, at(day));
    }
    return id;
  }

  /** UPS notices in the bell since the last call. */
  async function notices() {
    const { rows } = await db.execute<{ user_id: string; data: Record<string, unknown> }>(sql`
      UPDATE notifications.notification SET read_at = now()
       WHERE template = 'servicing.ups.due' AND read_at IS NULL
      RETURNING user_id, data`);
    return rows;
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    head = actor(await createUser(db, { role: "servicing" }), "servicing", PERMISSION_CODES);
    technician = actor(await createUser(db, { role: "technician" }), "technician", FIELD);
    second = actor(await createUser(db, { role: "technician" }), "technician", FIELD);
  });

  // Each test starts without lifts that have a UPS, so reminders are only its own.
  beforeEach(async () => {
    await db.execute(sql`UPDATE register.elevator SET ups = NULL, ups_since = NULL`);
    await notices();
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("a technician sets the link, its type and the UPS; no link clears the type; audited", async () => {
    const id = await lift(false);
    expect(await getElevator(db, head, id)).toMatchObject({
      dispatcherLink: null,
      dispatcherLinkType: null,
      ups: null,
    });
    const gsm = {
      elevatorId: id,
      dispatcherLink: "yes",
      dispatcherLinkType: "gsm",
      ups: "yes",
    } as const;
    await setElevatorLinkUps(db, technician, gsm, at("2026-02-01"));
    // Saving the same again changes nothing and keeps the day the UPS was marked.
    await setElevatorLinkUps(db, technician, gsm, at("2026-03-01"));
    expect(await getElevator(db, head, id)).toMatchObject({
      dispatcherLink: true,
      dispatcherLinkType: "gsm",
      ups: true,
      upsSince: "2026-02-01",
    });
    await setElevatorLinkUps(db, technician, { ...gsm, dispatcherLink: "no", ups: "no" });
    expect(await getElevator(db, head, id)).toMatchObject({
      dispatcherLink: false,
      dispatcherLinkType: null,
      ups: false,
      upsSince: null,
    });
    const { rows } = await db.execute<{ after: Record<string, unknown> }>(sql`
      SELECT after FROM audit.audit_log
       WHERE action = 'register.elevator.update' AND entity_id = ${id} ORDER BY id`);
    expect(rows.map((r) => r.after)).toEqual([
      { dispatcherLink: true, dispatcherLinkType: "gsm", ups: true },
      { dispatcherLink: false, dispatcherLinkType: null, ups: false },
    ]);
    const reader = actor(technician.userId, "technician", ["register.read"]);
    await expect(setElevatorLinkUps(db, reader, gsm)).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      setElevatorLinkUps(db, technician, { ...gsm, elevatorId: newId() }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("the equipment form leaves the link and UPS alone", async () => {
    const id = await lift();
    await updateElevator(db, head, { elevatorId: id, status: "active", stops: 9 });
    expect(await getElevator(db, head, id)).toMatchObject({ stops: 9, ups: true });
  });

  it("the list filters by link type, UPS and named lifts", async () => {
    const id = await lift(false);
    const other = await lift(false);
    await setElevatorLinkUps(db, technician, {
      elevatorId: id,
      dispatcherLink: "yes",
      dispatcherLinkType: "phone_cable",
      ups: "no",
    });
    type Filter = Parameters<typeof listElevatorTable>[2];
    const ids = async (filter: Filter) =>
      (await listElevatorTable(db, head, filter)).rows.map((r) => r.id);
    const matching: Filter[] = [
      { dispatcher: "phone_cable" },
      { dispatcher: "yes" },
      { ups: "no" },
      { ids: [id] },
    ];
    for (const filter of matching) {
      const found = await ids(filter);
      expect(found).toContain(id);
      expect(found).not.toContain(other);
    }
    const unknown: Filter[] = [{ dispatcher: "unknown" }, { ups: "unknown" }];
    for (const filter of unknown) {
      const found = await ids(filter);
      expect(found).toContain(other);
      expect(found).not.toContain(id);
    }
    expect(await ids({ dispatcher: "gsm" })).not.toContain(id);
    expect(await ids({ ids: [] })).toEqual([]);
  });

  it("a discharge is in the history and moves the due day; wrong ones are refused", async () => {
    const id = await lift();
    const on = (day: string) => getUpsDischarge(db, technician, { elevatorId: id }, at(day));
    expect(await on("2026-07-09")).toMatchObject({
      lastOn: null,
      dueOn: "2026-07-10",
      due: false,
    });
    expect(await on("2026-07-10")).toMatchObject({ due: true });
    expect((await listUpsDue(db, technician, at("2026-07-10"))).map((d) => d.elevatorId)).toEqual([
      id,
    ]);

    const record = (doneOn: string, elevatorId = id) =>
      recordUpsDischarge(db, technician, { elevatorId, doneOn }, at("2026-07-12"));
    await expect(record("2026-07-13")).rejects.toMatchObject({ code: "validation" });
    await expect(record("2026-07-12", await lift(false))).rejects.toMatchObject({ code: "no_ups" });
    await record("2026-07-11");
    expect(await on("2026-07-12")).toMatchObject({
      lastOn: "2026-07-11",
      dueOn: "2027-01-11",
      due: false,
    });
    const { items } = await getElevatorHistory(db, technician, { elevatorId: id });
    expect(items).toMatchObject([{ kind: "log", title: "ups_discharge" }]);
    await expect(record("2026-07-12", newId())).rejects.toMatchObject({ status: 404 });
    // The general log keeps the same rules.
    const ahead = {
      elevatorId: id,
      kind: "ups_discharge",
      occurredAt: "2030-01-01T10:00:00Z",
    } as const;
    await expect(addServiceLogEntry(db, technician, ahead)).rejects.toMatchObject({
      code: "validation",
    });
    const reader = actor(technician.userId, "technician", ["servicing.read", "register.read"]);
    await expect(
      recordUpsDischarge(db, reader, { elevatorId: id, doneOn: "2026-07-11" }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("a UPS fitted after the last discharge counts from its own day", async () => {
    const id = await lift();
    const done = { elevatorId: id, doneOn: "2026-02-01" };
    await recordUpsDischarge(db, technician, done, at("2026-02-01"));
    const set = { elevatorId: id, dispatcherLink: "unknown" } as const;
    await setElevatorLinkUps(db, head, { ...set, ups: "no" }, at("2026-09-01"));
    await setElevatorLinkUps(db, head, { ...set, ups: "yes" }, at("2026-10-01"));
    const now = await getUpsDischarge(db, technician, { elevatorId: id }, at("2026-10-02"));
    expect(now).toMatchObject({ dueOn: "2027-04-01", due: false });
  });

  it("reminds the assigned technicians, one notice each, then weekly until recorded", async () => {
    const [a, b, c] = [await lift(), await lift(), await lift()];
    await assignElevators(db, head, { userId: technician.userId, elevatorIds: [a, b] });
    await assignElevators(db, head, { userId: second.userId, elevatorIds: [b] });

    expect(await sendUpsReminders(db, at("2026-07-09"))).toEqual({ lifts: 0, people: 0 });
    expect(await sendUpsReminders(db, at("2026-07-10"))).toEqual({ lifts: 3, people: 3 });
    const sent = new Map((await notices()).map((n) => [n.user_id, n.data]));
    expect(sent.get(technician.userId)).toEqual({ count: 2 });
    // One lift: the notice names it and opens it.
    expect(sent.get(second.userId)).toMatchObject({
      count: 1,
      elevatorId: b,
      lift: expect.stringContaining("str. Ismail 5"),
    });
    // Nobody is assigned to c: the Head of Servicing hears of it.
    expect(sent.get(head.userId)).toMatchObject({ count: 1, elevatorId: c });

    expect(await sendUpsReminders(db, at("2026-07-10"))).toEqual({ lifts: 0, people: 0 });
    expect(await sendUpsReminders(db, at("2026-07-16"))).toEqual({ lifts: 0, people: 0 });
    await recordUpsDischarge(
      db,
      technician,
      { elevatorId: a, doneOn: "2026-07-16" },
      at("2026-07-16"),
    );
    // c left service: no reminder either.
    await updateElevator(db, head, { elevatorId: c, status: "decommissioned" });
    expect(await sendUpsReminders(db, at("2026-07-17"))).toEqual({ lifts: 1, people: 2 });
    expect((await notices()).map((n) => n.data.elevatorId)).toEqual([b, b]);
  });

  it("a technician who left does not swallow the reminder: the Head of Servicing gets it", async () => {
    const id = await lift();
    const gone = await createUser(db, { role: "technician" });
    await assignElevators(db, head, { userId: gone, elevatorIds: [id] });
    await db.execute(sql`UPDATE identity."user" SET deactivated_at = now() WHERE id = ${gone}`);
    await sendUpsReminders(db, at("2026-07-10"));
    expect((await notices()).map((n) => n.user_id)).toEqual([head.userId]);
  });
});
