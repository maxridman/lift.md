import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { demoIdno } from "../../scripts/seed/demo-register";
import { syncCatalog } from "../../src/modules/identity";
import {
  cancelRequest,
  createRequest,
  getRequest,
  listRequests,
  markOrdered,
  receiveLines,
} from "../../src/modules/procurement";
import { createProject, listProjectHistory } from "../../src/modules/projects";
import { createBuilding, createClient, createElevator } from "../../src/modules/register";
import {
  approveSparePart,
  recordSparePart,
  sendPartToProcurement,
} from "../../src/modules/servicing";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import {
  linkProcurementHandler,
  procurementHistoryHandler,
  requestFromSparePartHandler,
} from "../../src/worker/handlers/procurement";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * M4 phase 6 (plan row 6, acceptance 4): an approved spare part goes to
 * procurement through the worker on the approver's behalf, once per part;
 * the part learns its request; project requests and arrivals show in the
 * project's history. The jobs are run here with the relayed messages.
 */
describeWithDb("procurement bridges", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let head: UserActor;
  let headNoOrders: UserActor;
  let buyer: UserActor;
  let technician: UserActor;
  let elevatorId: string;
  let clientId: string;
  let buildingId: string;
  const deps = {
    now: () => new Date("2026-12-13T09:00:00Z"),
    periodLock: { isLockedFrom: async () => false },
  };

  const actor = (userId: string, role: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role,
    permissions: new Set(perms),
    requestId: newId(),
  });
  /** The relayed jobs of an aggregate's events, as the worker receives them. */
  const jobs = async (aggregateId: string, type: string) =>
    (
      await db.execute<{
        event_id: string;
        event_type: string;
        payload: unknown;
        occurred_at: Date;
      }>(
        sql`SELECT event_id, event_type, payload, occurred_at FROM platform.outbox
             WHERE aggregate_id = ${aggregateId} AND event_type = ${type} ORDER BY id`,
      )
    ).rows.map((r) => ({
      data: {
        eventId: r.event_id,
        type: r.event_type,
        payload: r.payload,
        occurredAt: new Date(r.occurred_at).toISOString(),
      },
    }));
  const partRow = async (id: string) =>
    (
      await db.execute<{ procurement_request_id: string | null }>(
        sql`SELECT procurement_request_id FROM servicing.spare_part_charge WHERE id = ${id}`,
      )
    ).rows[0]!;
  async function part(name: string) {
    const { id } = await recordSparePart(
      db,
      technician,
      { elevatorId, installedOn: "2026-12-10", partName: name, partCode: "C-9", quantity: "2" },
      deps,
    );
    return id;
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    // The worker loads the sender's permissions from the database: real roles.
    head = actor(await createUser(db, { role: "servicing" }), "servicing", PERMISSION_CODES);
    const noOrders = await createUser(db, { role: "accounting" });
    headNoOrders = actor(noOrders, "accounting", ["servicing.parts.approve", "billing.read"]);
    buyer = actor(await createUser(db, { role: "procurement" }), "procurement", PERMISSION_CODES);
    technician = actor(await createUser(db, { role: "technician" }), "technician", [
      "servicing.parts.write",
    ]);
    ({ id: clientId } = await createClient(db, head, {
      legalName: "Bridge Client SRL",
      legalAddress: "str. Test 3, Chișinău",
      idno: demoIdno(8301),
      documentLocale: "ro",
    }));
    ({ id: buildingId } = await createBuilding(db, head, {
      clientId,
      type: "residential",
      addressLine: "str. Bridge 1",
    }));
    ({ id: elevatorId } = await createElevator(db, head, { buildingId, entrance: "1" }));
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("orders an approved part once, on the approver's behalf, and links it", async () => {
    const id = await part("Contactor");
    await approveSparePart(db, head, { sparePartId: id, unitPriceBani: 45_000 }, deps);
    const [asked] = await jobs(id, "servicing.spare_part.procurement_requested.v1");
    const fromPart = requestFromSparePartHandler(db);
    expect(await fromPart(asked!)).toBe("created");
    expect(await fromPart(asked!)).toBe("duplicate");

    // A second "send" while the request is live is refused by the worker, not doubled.
    const [request] = (await listRequests(db, buyer)).filter((r) => r.request.originId === id);
    expect(request!.request).toMatchObject({
      originType: "spare_part",
      elevatorId,
      requestedBy: head.userId,
      status: "new",
    });
    await sendPartToProcurement(db, head, { sparePartId: id });
    const asks = await jobs(id, "servicing.spare_part.procurement_requested.v1");
    expect(asks).toHaveLength(2);
    expect(await fromPart(asks[1]!)).toBe("already_requested");

    const { lines } = await getRequest(db, buyer, { id: request!.request.id });
    expect(lines.map((l) => [l.name, l.code, l.quantity, l.unit])).toEqual([
      ["Contactor", "C-9", "2.000", "buc"],
    ]);

    const [created] = await jobs(request!.request.id, "procurement.request.created.v1");
    const link = linkProcurementHandler(db);
    expect(await link(created!)).toBe("linked");
    expect(await link(created!)).toBe("unchanged");
    expect((await partRow(id)).procurement_request_id).toBe(request!.request.id);
    await expect(sendPartToProcurement(db, head, { sparePartId: id })).rejects.toMatchObject({
      code: "part_already_requested",
    });
    // No project: nothing for project history.
    expect(await procurementHistoryHandler(db)(created!)).toBe("no_project");

    // Cancelled: the part forgets the request and can be sent again.
    await cancelRequest(db, buyer, { id: request!.request.id, version: 1, reason: "Wrong part" });
    const [cancelled] = await jobs(request!.request.id, "procurement.request.cancelled.v1");
    expect(await link(cancelled!)).toBe("unlinked");
    expect(await link(cancelled!)).toBe("unchanged");
    expect((await partRow(id)).procurement_request_id).toBeNull();
    await sendPartToProcurement(db, head, { sparePartId: id });
    const again = await jobs(id, "servicing.spare_part.procurement_requested.v1");
    expect(await fromPart(again[2]!)).toBe("created");
    // A link job for the cancelled request arriving late links nothing.
    expect(await link(created!)).toBe("cancelled");
  });

  it("turns the switch off for an approver who may not order", async () => {
    const id = await part("Door motor");
    await approveSparePart(db, headNoOrders, { sparePartId: id, unitPriceBani: 10_000 }, deps);
    expect(await jobs(id, "servicing.spare_part.procurement_requested.v1")).toEqual([]);
    await expect(
      sendPartToProcurement(db, headNoOrders, { sparePartId: id }),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  it("creates nothing when the sender lost the right before the job ran", async () => {
    const id = await part("Brake pad");
    await approveSparePart(db, head, { sparePartId: id, unitPriceBani: 10_000 }, deps);
    const [asked] = await jobs(id, "servicing.spare_part.procurement_requested.v1");
    // Same event, sent by someone who may not order (as if revoked meanwhile).
    const data = asked!.data as { payload: Record<string, unknown> };
    const job = {
      data: { ...data, payload: { ...data.payload, requestedBy: headNoOrders.userId } },
    };
    expect(await requestFromSparePartHandler(db)(job)).toBe("not_allowed");
    expect((await listRequests(db, buyer)).filter((r) => r.request.originId === id)).toEqual([]);
    const audit = await db.execute<{ action: string }>(
      sql`SELECT action FROM audit.audit_log WHERE entity_id = ${id} ORDER BY occurred_at, id`,
    );
    expect(audit.rows.map((r) => r.action)).toContain("procurement.request.skip");
  });

  it("leaves procurement out when the switch is off; a part not approved can't be sent", async () => {
    const id = await part("Sensor");
    await expect(sendPartToProcurement(db, head, { sparePartId: id })).rejects.toMatchObject({
      code: "part_not_approved",
    });
    await approveSparePart(
      db,
      head,
      { sparePartId: id, unitPriceBani: 5_000, orderThroughProcurement: false },
      deps,
    );
    expect(await jobs(id, "servicing.spare_part.procurement_requested.v1")).toEqual([]);
  });

  it("shows project requests and arrivals in the project's history, once", async () => {
    const project = await createProject(db, head, { title: "Lift B", clientId, buildingId });
    const { id } = await createRequest(db, head, {
      origin: "project_stage",
      projectId: project.id,
      stage: "procurement",
      lines: [{ name: "Cabin", quantity: "1", unit: "buc" }],
    });
    const history = procurementHistoryHandler(db);
    const [created] = await jobs(id, "procurement.request.created.v1");
    expect(await history(created!)).toBe("recorded");
    expect(await history(created!)).toBe("duplicate");
    await markOrdered(db, buyer, { id, version: 1 });
    const { lines } = await getRequest(db, buyer, { id });
    await receiveLines(db, buyer, {
      id,
      version: 2,
      lines: [{ lineId: lines[0]!.id, quantity: "1" }],
    });
    const [received] = await jobs(id, "procurement.goods.received.v1");
    expect(await history(received!)).toBe("recorded");

    const events = await listProjectHistory(db, head, { id: project.id });
    const procurement = events.filter((e) => e.type.startsWith("procurement."));
    expect(procurement.map((e) => [e.type, e.data, e.actorId])).toEqual(
      expect.arrayContaining([
        ["procurement.requested", { requestId: id, number: expect.any(String) }, head.userId],
        [
          "procurement.received",
          { requestId: id, number: expect.any(String), complete: true },
          buyer.userId,
        ],
      ]),
    );
    expect(procurement).toHaveLength(2);
  });
});
