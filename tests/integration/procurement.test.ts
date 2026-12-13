import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { demoIdno } from "../../scripts/seed/demo-register";
import { syncCatalog } from "../../src/modules/identity";
import {
  archiveSupplier,
  cancelRequest,
  createRequest,
  createSupplier,
  getRequest,
  listRequests,
  listSuppliers,
  markOrdered,
  notifyRequestCreated,
  receiveLines,
  updateSupplier,
} from "../../src/modules/procurement";
import { createProject, setProjectStatus } from "../../src/modules/projects";
import { createBuilding, createClient } from "../../src/modules/register";
import {
  PERMISSION_CODES,
  type PermissionCode,
  systemActor,
  type UserActor,
} from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden, NotFound } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * M4 phase 5 (plan row 5): suppliers and purchase requests, by hand or for a
 * project stage; ordered, received in parts, cancelled. Statuses only move
 * forward, lines freeze once ordered, and the right people hear about it.
 */
describeWithDb("procurement", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let buyer: UserActor;
  let otherBuyer: string;
  let installer: UserActor;
  let servicing: UserActor;
  let technician: UserActor;
  const t0 = new Date("2026-12-13T09:00:00Z");
  const deps = { now: () => t0 };
  const REQUESTER: PermissionCode[] = [
    "procurement.read",
    "procurement.request.create",
    "projects.read",
  ];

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
  const events = async (id: string) =>
    (
      await db.execute<{ event_type: string; id: string }>(
        sql`SELECT event_type, id FROM platform.outbox WHERE aggregate_id = ${id} ORDER BY id`,
      )
    ).rows;
  const inbox = async (userId: string) =>
    (
      await db.execute<{ template: string; data: Record<string, string> }>(
        sql`SELECT template, data FROM notifications.notification WHERE user_id = ${userId} ORDER BY created_at, id`,
      )
    ).rows;
  const manual = (
    lines: { name: string; code: string | null; quantity: string; unit: string }[] = [
      { name: "Door roller", code: "DR-1", quantity: "4", unit: "buc" },
    ],
  ) => ({ origin: "manual" as const, note: "For the stock", lines });

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    buyer = actor(await createUser(db, { role: "procurement" }), "procurement", PERMISSION_CODES);
    otherBuyer = await createUser(db, { role: "procurement" });
    installer = actor(await createUser(db, { role: "installation" }), "installation", REQUESTER);
    servicing = actor(await createUser(db, { role: "servicing" }), "servicing", REQUESTER);
    technician = actor(await createUser(db, { role: "technician" }), "technician", []);
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("keeps suppliers: one IDNO each, edits by version, archived not deleted", async () => {
    const { id } = await createSupplier(
      db,
      buyer,
      { name: "Lift Parts SRL", idno: demoIdno(8101), phone: "+373 22 000000" },
      deps,
    );
    await expect(
      createSupplier(db, buyer, { name: "Copy SRL", idno: demoIdno(8101) }, deps),
    ).rejects.toMatchObject({ code: "supplier_idno_taken" });
    await updateSupplier(
      db,
      buyer,
      {
        id,
        version: 1,
        name: "Lift Parts SRL",
        idno: demoIdno(8101),
        phone: "+373 22 000000",
        email: "o@parts.md",
      },
      deps,
    );
    await expect(
      updateSupplier(db, buyer, { id, version: 1, name: "Stale" }, deps),
    ).rejects.toMatchObject({ code: "stale_supplier" });
    await archiveSupplier(db, buyer, { id }, deps);
    expect((await listSuppliers(db, buyer)).map((s) => s.id)).not.toContain(id);
    expect((await listSuppliers(db, buyer, { includeArchived: true })).map((s) => s.id)).toContain(
      id,
    );
    expect(await audit(id)).toEqual([
      "procurement.supplier.create",
      "procurement.supplier.update",
      "procurement.supplier.archive",
    ]);
    await expect(createSupplier(db, installer, { name: "No" })).rejects.toBeInstanceOf(Forbidden);
  });

  it("creates a request by hand and tells whoever orders, once, except the requester", async () => {
    const { id, number } = await createRequest(db, installer, manual(), deps);
    expect(number).toMatch(/^CA-\d{4,}$/);
    const detail = await getRequest(db, installer, { id });
    expect(detail.request).toMatchObject({ status: "new", originType: "manual", version: 1 });
    expect(detail.lines.map((l) => [l.position, l.name, l.quantity, l.quantityReceived])).toEqual([
      [1, "Door roller", "4.000", "0.000"],
    ]);
    expect(await audit(id)).toEqual(["procurement.request.create"]);
    const [event] = await events(id);
    expect(event!.event_type).toBe("procurement.request.created.v1");

    const payload = (
      await db.execute<{ payload: unknown }>(
        sql`SELECT payload FROM platform.outbox WHERE id = ${event!.id}`,
      )
    ).rows[0]!.payload;
    const worker = systemActor("worker:procurement.notify-created", ["procurement.manage"], {
      requestId: newId(),
    });
    const job = { eventId: newId(), payload };
    expect(await notifyRequestCreated(db, worker, job)).toBe("notified");
    expect(await notifyRequestCreated(db, worker, job)).toBe("duplicate");
    expect((await inbox(otherBuyer)).filter((n) => n.data.requestId === id)).toEqual([
      { template: "procurement.request.created", data: { requestId: id, number } },
    ]);
    expect((await inbox(installer.userId)).filter((n) => n.data.requestId === id)).toEqual([]);
    await expect(createRequest(db, technician, manual())).rejects.toBeInstanceOf(Forbidden);
  });

  it("links a request to a project stage of an open project only", async () => {
    const { id: clientId } = await createClient(db, buyer, {
      legalName: "Procurement Client SRL",
      legalAddress: "str. Test 2, Chișinău",
      idno: demoIdno(8201),
      documentLocale: "ro",
    });
    const { id: buildingId } = await createBuilding(db, buyer, {
      clientId,
      type: "commercial",
      addressLine: "str. Procurement 1",
    });
    const project = await createProject(db, buyer, { title: "Lift A", clientId, buildingId });
    const { id } = await createRequest(
      db,
      installer,
      { ...manual(), origin: "project_stage", projectId: project.id, stage: "procurement" },
      deps,
    );
    const { request } = await getRequest(db, buyer, { id });
    const stage = await db.execute<{ id: string }>(
      sql`SELECT id FROM projects.project_stage WHERE project_id = ${project.id} AND kind = 'procurement'`,
    );
    expect(request).toMatchObject({
      originType: "project_stage",
      projectId: project.id,
      originId: stage.rows[0]!.id,
    });
    expect(
      (await listRequests(db, buyer, { projectId: project.id })).map((r) => r.request.id),
    ).toEqual([id]);

    await setProjectStatus(db, buyer, {
      id: project.id,
      status: "cancelled",
      reason: "Client left",
    });
    await expect(
      createRequest(db, installer, {
        ...manual(),
        origin: "project_stage",
        projectId: project.id,
        stage: "procurement",
      }),
    ).rejects.toMatchObject({ code: "project_not_active" });
    const noProjects = actor(installer.userId, "installation", [
      "procurement.read",
      "procurement.request.create",
    ]);
    await expect(
      createRequest(db, noProjects, {
        ...manual(),
        origin: "project_stage",
        projectId: project.id,
        stage: "ordering",
      }),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  it("orders, receives in parts, then completes; never more than ordered", async () => {
    const { id: supplierId } = await createSupplier(db, buyer, { name: "Kone Parts" }, deps);
    const { id, number } = await createRequest(
      db,
      installer,
      manual([
        { name: "Rope 10 mm", code: null, quantity: "120.5", unit: "m" },
        { name: "Button", code: "B-2", quantity: "2", unit: "buc" },
      ]),
      deps,
    );
    const { lines } = await getRequest(db, buyer, { id });
    const [rope, button] = lines;
    await expect(
      receiveLines(db, buyer, { id, version: 1, lines: [{ lineId: rope!.id, quantity: "1" }] }),
    ).rejects.toMatchObject({ code: "not_ordered" });
    await markOrdered(
      db,
      buyer,
      { id, version: 1, supplierId, orderReference: "PO 77", expectedOn: "2026-12-20" },
      deps,
    );
    await expect(markOrdered(db, buyer, { id, version: 2 }, deps)).rejects.toMatchObject({
      code: "request_not_new",
    });
    await expect(markOrdered(db, installer, { id, version: 2 })).rejects.toBeInstanceOf(Forbidden);
    // Late once its expected day has passed (the overview's link).
    const late = async (expectedBefore: string) =>
      (await listRequests(db, buyer, { statuses: ["ordered"], expectedBefore })).map(
        (r) => r.request.id,
      );
    expect(await late("2026-12-20")).not.toContain(id);
    expect(await late("2026-12-21")).toContain(id);

    // Frozen once ordered: the database refuses a change of what was ordered.
    await expect(
      db.execute(
        sql`UPDATE procurement.purchase_request_line SET quantity = 999 WHERE id = ${rope!.id}`,
      ),
    ).rejects.toThrow();

    await expect(
      receiveLines(db, buyer, { id, version: 2, lines: [{ lineId: rope!.id, quantity: "121" }] }),
    ).rejects.toMatchObject({ code: "over_receipt" });
    expect(
      await receiveLines(
        db,
        buyer,
        { id, version: 2, lines: [{ lineId: rope!.id, quantity: "100" }] },
        deps,
      ),
    ).toEqual({ status: "partially_received" });
    await expect(
      receiveLines(db, buyer, { id, version: 2, lines: [{ lineId: button!.id, quantity: "2" }] }),
    ).rejects.toMatchObject({ code: "stale_request" });
    expect(
      await receiveLines(
        db,
        buyer,
        {
          id,
          version: 3,
          lines: [
            { lineId: rope!.id, quantity: "20.5" },
            { lineId: button!.id, quantity: "2" },
          ],
        },
        deps,
      ),
    ).toEqual({ status: "received" });

    const done = await getRequest(db, buyer, { id });
    expect(done.request).toMatchObject({ status: "received", supplierId, orderReference: "PO 77" });
    expect(done.supplierName).toBe("Kone Parts");
    expect(done.lines.map((l) => l.quantityReceived)).toEqual(["120.500", "2.000"]);
    expect(await audit(id)).toEqual([
      "procurement.request.create",
      "procurement.request.order",
      "procurement.request.receive",
      "procurement.request.receive",
    ]);
    expect((await events(id)).map((e) => e.event_type)).toEqual([
      "procurement.request.created.v1",
      "procurement.goods.received.v1",
      "procurement.goods.received.v1",
    ]);
    expect((await inbox(installer.userId)).filter((n) => n.data.requestId === id)).toEqual([
      { template: "procurement.goods.partial", data: { requestId: id, number } },
      { template: "procurement.goods.received", data: { requestId: id, number } },
    ]);
    // Born new: a request can't be inserted as already ordered.
    await expect(
      db.execute(sql`
        INSERT INTO procurement.purchase_request (id, number, origin_type, status, ordered_at, ordered_by, requested_by, updated_by)
        VALUES (${newId()}, 'CA-99999', 'manual', 'ordered', now(), ${buyer.userId}, ${buyer.userId}, ${buyer.userId})`),
    ).rejects.toThrow();
    // Final and forward-only in the database too.
    await expect(
      db.execute(sql`UPDATE procurement.purchase_request SET status = 'ordered' WHERE id = ${id}`),
    ).rejects.toThrow();
    await expect(
      cancelRequest(db, buyer, { id, version: 4, reason: "Too late" }),
    ).rejects.toMatchObject({ code: "request_not_cancellable" });
  });

  it("lets a requester withdraw their own new request; ordered ones only procurement cancels", async () => {
    const mine = await createRequest(db, installer, manual(), deps);
    const theirs = await createRequest(db, servicing, manual(), deps);
    await expect(
      cancelRequest(db, installer, { id: theirs.id, version: 1, reason: "Not mine" }),
    ).rejects.toBeInstanceOf(NotFound);
    await cancelRequest(db, installer, { id: mine.id, version: 1, reason: "Found one in stock" });
    expect((await getRequest(db, buyer, { id: mine.id })).request).toMatchObject({
      status: "cancelled",
      cancelReason: "Found one in stock",
      cancelledBy: installer.userId,
    });

    await markOrdered(db, buyer, { id: theirs.id, version: 1 }, deps);
    await expect(
      cancelRequest(db, servicing, { id: theirs.id, version: 2, reason: "Changed my mind" }),
    ).rejects.toBeInstanceOf(Forbidden);
    await cancelRequest(db, buyer, { id: theirs.id, version: 2, reason: "Supplier closed" });
    expect((await events(theirs.id)).map((e) => e.event_type)).toContain(
      "procurement.request.cancelled.v1",
    );
    expect(
      (await listRequests(db, buyer, { statuses: ["cancelled"] })).map((r) => r.request.id),
    ).toEqual(expect.arrayContaining([mine.id, theirs.id]));
    await expect(
      cancelRequest(db, technician, { id: mine.id, version: 2, reason: "x x x" }),
    ).rejects.toBeInstanceOf(Forbidden);
  });
});
