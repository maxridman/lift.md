import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createBuilding, createClient, createElevator } from "../../src/modules/register";
import {
  assignElevators,
  listAssignableStaff,
  listElevatorAssignees,
  listMyElevatorIds,
  unassignElevators,
} from "../../src/modules/servicing";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden, NotFound, ValidationFailed } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * M5 phase 3 (ADR-063, OQ-26): the Head of Servicing assigns field staff to
 * elevators; only staff who write the service log can be assigned; repeats
 * are no-ops; every change is audited; a technician lists their own lifts.
 */
describeWithDb("servicing technician assignments", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let head: UserActor;
  let technician: UserActor;
  let accountant: UserActor;
  const now = () => new Date("2026-12-14T09:00:00Z");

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
      "servicing.log.write",
    ]);
    accountant = actor(await createUser(db, { role: "accounting" }), "accounting", [
      "servicing.read",
    ]);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("assigns, ignores repeats, audits and lists both ways", async () => {
    const [a, b] = [await elevator(), await elevator()];
    expect(
      await assignElevators(
        db,
        head,
        { userId: technician.userId, elevatorIds: [a, b, a] },
        { now },
      ),
    ).toEqual({ added: 2 });
    expect(
      await assignElevators(db, head, { userId: technician.userId, elevatorIds: [a] }, { now }),
    ).toEqual({ added: 0 });
    expect(await listElevatorAssignees(db, accountant, { elevatorId: a })).toEqual([
      expect.objectContaining({ userId: technician.userId }),
    ]);
    expect((await listMyElevatorIds(db, technician)).sort()).toEqual([a, b].sort());
    const { rows } = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM audit.audit_log WHERE action = 'servicing.assignment.add'`);
    expect(rows[0]!.n).toBe(2);

    expect(
      await unassignElevators(db, head, { userId: technician.userId, elevatorIds: [a] }, { now }),
    ).toEqual({ removed: 1 });
    expect(
      await unassignElevators(db, head, { userId: technician.userId, elevatorIds: [a] }, { now }),
    ).toEqual({ removed: 0 });
    expect(await listMyElevatorIds(db, technician)).toEqual([b]);
    // Assigned again after an unassignment: a new live row.
    await assignElevators(db, head, { userId: technician.userId, elevatorIds: [a] }, { now });
    expect((await listMyElevatorIds(db, technician)).sort()).toEqual([a, b].sort());
  });

  it("assigns only field staff, to elevators that exist", async () => {
    const lift = await elevator();
    await expect(
      assignElevators(db, head, { userId: accountant.userId, elevatorIds: [lift] }),
    ).rejects.toBeInstanceOf(ValidationFailed);
    await expect(
      assignElevators(db, head, { userId: technician.userId, elevatorIds: [newId()] }),
    ).rejects.toBeInstanceOf(NotFound);
    const staff = await listAssignableStaff(db, head);
    expect(staff.map((s) => s.id)).toContain(technician.userId);
    expect(staff.map((s) => s.id)).not.toContain(accountant.userId);
  });

  it("needs servicing.assignment.write", async () => {
    const lift = await elevator();
    await expect(
      assignElevators(db, technician, { userId: technician.userId, elevatorIds: [lift] }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      unassignElevators(db, technician, { userId: technician.userId, elevatorIds: [lift] }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(listAssignableStaff(db, technician)).rejects.toBeInstanceOf(Forbidden);
  });
});
