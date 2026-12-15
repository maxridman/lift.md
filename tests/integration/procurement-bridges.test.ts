import { createHash } from "node:crypto";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { demoIdno } from "../../scripts/seed/demo-register";
import { createFakeStorage } from "../../src/integrations/s3/fake";
import { beginUpload, completeUpload, scanFile, verifyUpload } from "../../src/modules/documents";
import { syncCatalog } from "../../src/modules/identity";
import {
  cancelRequest,
  createRequest,
  getRequest,
  listBuyers,
  listRequests,
  markOrdered,
  receiveLines,
  setRequestBuyer,
} from "../../src/modules/procurement";
import { createProject, listProjectHistory } from "../../src/modules/projects";
import { createBuilding, createClient, createElevator } from "../../src/modules/register";
import {
  approveSparePart,
  recordSparePart,
  sendPartToProcurement,
  SERVICING_MEDIA,
} from "../../src/modules/servicing";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Conflict, Forbidden } from "../../src/platform/problem";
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
  /** The buyer tasks of a request (CRM revision 2 PR G), oldest first. */
  const buyerTasks = async (requestId: string) =>
    (
      await db.execute<{
        assignee_id: string;
        status: string;
        title: string;
        project_id: string | null;
      }>(
        sql`SELECT assignee_id, status, title, project_id FROM tasks.task
             WHERE source = 'purchase' AND source_ref = ${requestId} ORDER BY created_at, id`,
      )
    ).rows;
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

  it("sends an unpriced part with its responsible buyer, link and photos (CRM revision 1, remark 2)", async () => {
    const id = await part("Senzor ușă");
    // A checked photo the approver uploads for the order.
    const storage = createFakeStorage();
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0,
      1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89,
    ]);
    const sha256 = createHash("sha256").update(png).digest("hex");
    const upload = await beginUpload(
      db,
      head,
      storage,
      { originalName: "senzor.png", sizeBytes: png.byteLength, sha256 },
      SERVICING_MEDIA,
    );
    storage.upload(upload.uploadUrl, png, "image/png");
    await completeUpload(db, head, { fileId: upload.fileId }, SERVICING_MEDIA);
    const eventOf = async (type: string) =>
      (
        await db.execute<{ event_id: string }>(sql`
          SELECT event_id FROM platform.outbox
           WHERE event_type = ${type} AND aggregate_id = ${upload.fileId}`)
      ).rows[0]!.event_id;
    await verifyUpload(db, storage, {
      fileId: upload.fileId,
      eventId: await eventOf("documents.file.uploaded.v1"),
    });
    await scanFile(
      db,
      { storage },
      { fileId: upload.fileId, eventId: await eventOf("documents.file.stored.v1") },
    );

    const buyers = await listBuyers(db, head);
    expect(buyers.map((b) => b.id)).toContain(buyer.userId);
    await expect(listBuyers(db, technician)).rejects.toBeInstanceOf(Forbidden);

    expect(
      await approveSparePart(
        db,
        head,
        {
          sparePartId: id,
          assigneeId: buyer.userId,
          referenceUrl: "https://shop.example/senzor",
          fileIds: [upload.fileId],
        },
        deps,
      ),
    ).toEqual({ billInMonth: null });
    const [asked] = await jobs(id, "servicing.spare_part.procurement_requested.v1");
    expect(asked!.data.payload).not.toHaveProperty("unitPriceBani");
    expect(await requestFromSparePartHandler(db)(asked!)).toBe("created");

    const [request] = (await listRequests(db, buyer)).filter((r) => r.request.originId === id);
    expect(request!.request).toMatchObject({
      assigneeId: buyer.userId,
      referenceUrl: "https://shop.example/senzor",
    });
    const detail = await getRequest(db, buyer, { id: request!.request.id });
    expect(detail.files.map((f) => f.name)).toEqual(["senzor.png"]);
    const { rows } = await db.execute<{ owner_module: string }>(
      sql`SELECT owner_module FROM documents.file WHERE id = ${upload.fileId}`,
    );
    expect(rows[0]!.owner_module).toBe("procurement");
    // The buyer got a task for it (CRM revision 2 PR G).
    expect(await buyerTasks(request!.request.id)).toEqual([
      expect.objectContaining({ assignee_id: buyer.userId, status: "open" }),
    ]);
  });

  it("leaves out a responsible person who does not buy", async () => {
    const id = await part("Rolă");
    await approveSparePart(
      db,
      head,
      { sparePartId: id, unitPriceBani: 100, assigneeId: technician.userId },
      deps,
    );
    const [asked] = await jobs(id, "servicing.spare_part.procurement_requested.v1");
    expect(await requestFromSparePartHandler(db)(asked!)).toBe("created");
    const [request] = (await listRequests(db, buyer)).filter((r) => r.request.originId === id);
    expect(request!.request.assigneeId).toBeNull();
    expect(await buyerTasks(request!.request.id)).toEqual([]);
  });

  it("gives the buyer of a project request a task, moves it with the buyer and closes it on arrival (PR G)", async () => {
    const other = actor(
      await createUser(db, { role: "procurement" }),
      "procurement",
      PERMISSION_CODES,
    );
    const project = await createProject(db, head, { title: "Lift G", clientId, buildingId });
    const { id, number } = await createRequest(db, head, {
      origin: "project_stage",
      projectId: project.id,
      stage: "procurement",
      assigneeId: buyer.userId,
      neededBy: "2026-12-20",
      lines: [{ name: "Cablu", quantity: "10", unit: "m" }],
    });
    expect(await buyerTasks(id)).toEqual([
      {
        assignee_id: buyer.userId,
        status: "open",
        title: `${number} · Cablu`,
        project_id: project.id,
      },
    ]);
    // Only for projects: Installation > Material Requests.
    const forProjects = await listRequests(db, buyer, { projectsOnly: true });
    expect(forProjects.every((r) => r.request.projectId !== null)).toBe(true);
    expect(forProjects.map((r) => r.request.id)).toContain(id);

    // Someone who doesn't buy can't be named.
    await expect(
      setRequestBuyer(db, buyer, { id, version: 1, assigneeId: technician.userId }),
    ).rejects.toBeInstanceOf(Conflict);
    await expect(
      setRequestBuyer(db, technician, { id, version: 1, assigneeId: other.userId }),
    ).rejects.toBeInstanceOf(Forbidden);

    await setRequestBuyer(db, buyer, { id, version: 1, assigneeId: other.userId });
    expect((await buyerTasks(id)).map((t) => [t.assignee_id, t.status])).toEqual([
      [buyer.userId, "cancelled"],
      [other.userId, "open"],
    ]);
    // Back to the first buyer: their task opens again, no second one.
    await setRequestBuyer(db, buyer, { id, version: 2, assigneeId: buyer.userId });
    expect((await buyerTasks(id)).map((t) => [t.assignee_id, t.status])).toEqual([
      [buyer.userId, "open"],
      [other.userId, "cancelled"],
    ]);

    await markOrdered(db, buyer, { id, version: 3 });
    const { lines } = await getRequest(db, buyer, { id });
    await receiveLines(db, buyer, {
      id,
      version: 4,
      lines: [{ lineId: lines[0]!.id, quantity: "4" }],
    });
    expect((await buyerTasks(id))[0]!.status).toBe("open");
    await receiveLines(db, buyer, {
      id,
      version: 5,
      lines: [{ lineId: lines[0]!.id, quantity: "6" }],
    });
    expect((await buyerTasks(id)).map((t) => t.status)).toEqual(["done", "cancelled"]);
    await expect(
      setRequestBuyer(db, buyer, { id, version: 6, assigneeId: other.userId }),
    ).rejects.toBeInstanceOf(Conflict);
  });

  it("cancels the buyer's task with the request, and when the buyer is cleared", async () => {
    const { id } = await createRequest(db, head, {
      origin: "manual",
      assigneeId: buyer.userId,
      lines: [{ name: "Ulei", quantity: "1", unit: "l" }],
    });
    await setRequestBuyer(db, buyer, { id, version: 1, assigneeId: null });
    expect((await buyerTasks(id)).map((t) => t.status)).toEqual(["cancelled"]);
    await setRequestBuyer(db, buyer, { id, version: 2, assigneeId: buyer.userId });
    expect((await buyerTasks(id)).map((t) => t.status)).toEqual(["open"]);
    await cancelRequest(db, buyer, { id, version: 3, reason: "Not needed" });
    expect((await buyerTasks(id)).map((t) => t.status)).toEqual(["cancelled"]);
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
