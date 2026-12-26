import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import {
  describeFiles,
  type FileSummary,
  transferFiles,
  type UploadPolicy,
} from "@/modules/documents";
import { listPermissionHolders, listStaff } from "@/modules/identity";
import { notifyUsers } from "@/modules/notifications";
import { getProject } from "@/modules/projects";
import { assignPurchaseTask, closePurchaseTasks } from "@/modules/tasks";
import { actingUser, type ActorContext, authorize, can, systemActor } from "@/platform/actor";
import { type Db, type DbExecutor, postgresError, type Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit, markProcessed } from "@/platform/outbox";
import { Conflict, Forbidden, NotFound } from "@/platform/problem";

import {
  insertRequest,
  insertRequestFiles,
  nextRequestNumber,
  type RequestLineRow,
  type RequestListRow,
  type RequestRow,
  selectLines,
  selectLiveRequestForPart,
  selectRequest,
  selectRequestFileIds,
  selectRequests,
  selectSupplier,
  setLineReceived,
  updateRequestRow,
} from "../db/requests";
import { canCancel, receive, type RequestStatus } from "../engine/receipt";
import {
  cancelRequestSchema,
  createRequestSchema,
  listRequestsSchema,
  markOrderedSchema,
  receiveLinesSchema,
  requestIdSchema,
  setRequestBuyerSchema,
} from "../schemas";
import { settleQuotes } from "./quotes";
import { assertSafeToOrder, certificatesOf, type LineCertificate } from "./safety";

/**
 * Purchase requests (M4 phase 5, ADR-058): what someone needs bought, by
 * hand or for a project stage, tracked new, ordered, partially received,
 * received (or cancelled). Statuses only move forward and lines are frozen
 * once ordered (the database holds both). Every change writes an audit row
 * and an outbox event in the same transaction.
 */
export type PurchaseRequest = RequestRow;
export type PurchaseRequestLine = RequestLineRow;
export type PurchaseRequestListItem = RequestListRow;

export interface Deps {
  now?: () => Date;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

const READ = "procurement.read" as const;
const CREATE = "procurement.request.create" as const;
const MANAGE = "procurement.manage" as const;

export const REQUEST_CREATED = "procurement.request.created.v1";
export const GOODS_RECEIVED = "procurement.goods.received.v1";
export const REQUEST_CANCELLED = "procurement.request.cancelled.v1";
export const NOTIFY_CREATED_SUBSCRIBER = "procurement.notify-created";
export const FROM_SPARE_PART_SUBSCRIBER = "procurement.from-spare-part";

async function lockRequest(tx: Tx, id: string): Promise<RequestRow> {
  const row = await selectRequest(tx, id, { lock: true });
  if (!row) throw new NotFound();
  return row;
}

function assertVersion(row: RequestRow, version: number) {
  if (row.version !== version) throw new Conflict("stale_request");
}

async function mapRequestConflicts<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const pg = postgresError(error);
    if (pg?.code === "23505" && pg.constraint === "purchase_request_spare_part_uq") {
      throw new Conflict("part_already_requested");
    }
    throw error;
  }
}

const TASKS_WORK = "tasks.work" as const;

/** The buyer, when they hold procurement.manage; otherwise a Conflict on the field. */
async function assertBuyer(tx: DbExecutor, ctx: ActorContext, assigneeId: string): Promise<void> {
  const buyers = await listPermissionHolders(tx, buyersReader(ctx), { permission: MANAGE });
  if (!buyers.includes(assigneeId)) {
    throw new Conflict("buyer_not_allowed", [{ path: "assigneeId", code: "buyer_not_allowed" }]);
  }
}

/**
 * The buyer's task (Overview > Tasks): "CA-0012 · first item", due when the
 * goods are needed. Given by whoever named the buyer, when they may give
 * tasks (everyone holds tasks.work; anyone else names a buyer without one).
 */
async function giveBuyerTask(
  tx: DbExecutor,
  ctx: ActorContext,
  request: {
    id: string;
    number: string;
    assigneeId: string;
    firstItem: string;
    neededBy: string | null;
    projectId: string | null;
    elevatorId: string | null;
  },
  deps: Deps,
): Promise<void> {
  if (!can(ctx, TASKS_WORK)) return;
  await assignPurchaseTask(
    tx,
    ctx,
    {
      assigneeId: request.assigneeId,
      title: `${request.number} · ${request.firstItem}`.slice(0, 200),
      requestId: request.id,
      dueOn: request.neededBy,
      projectId: request.projectId,
      elevatorId: request.projectId ? null : request.elevatorId,
    },
    deps,
  );
}

async function closeBuyerTasks(
  tx: DbExecutor,
  ctx: ActorContext,
  requestId: string,
  status: "done" | "cancelled",
  deps: Deps,
): Promise<void> {
  if (!can(ctx, TASKS_WORK)) return;
  await closePurchaseTasks(tx, ctx, { requestIds: [requestId], status }, deps);
}

export async function createRequest(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof createRequestSchema>,
  deps: Deps = {},
): Promise<{ id: string; number: string }> {
  authorize(ctx, CREATE);
  const data = createRequestSchema.parse(input);
  const by = actingUser(ctx, CREATE);
  let projectId: string | null = null;
  let originId: string | null = null;
  if (data.origin === "project_stage") {
    const { project, stages } = await getProject(db, ctx, { id: data.projectId });
    if (project.status !== "active" && project.status !== "on_hold") {
      throw new Conflict("project_not_active");
    }
    const stage = stages.find((s) => s.kind === data.stage);
    if (!stage) throw new NotFound();
    projectId = project.id;
    originId = stage.id;
  }
  const id = newId();
  const at = clock(deps);
  const number = await mapRequestConflicts(() =>
    db.transaction(async (tx) => {
      const number = await nextRequestNumber(tx);
      const assigneeId = data.assigneeId ?? null;
      if (assigneeId) await assertBuyer(tx, ctx, assigneeId);
      await insertRequest(
        tx,
        {
          id,
          number,
          assigneeId,
          originType: data.origin,
          originId,
          projectId,
          elevatorId: null,
          note: data.note,
          neededBy: data.neededBy ?? null,
          status: "new",
          requestedBy: by,
          createdAt: at,
          updatedBy: by,
          updatedAt: at,
        },
        data.lines.map((l, i) => ({
          id: newId(),
          requestId: id,
          position: i + 1,
          name: l.name,
          code: l.code,
          quantity: l.quantity,
          unit: l.unit,
        })),
      );
      await recordAudit(tx, ctx, {
        action: "procurement.request.create",
        entityType: "purchase_request",
        entityId: id,
        before: null,
        after: {
          number,
          origin: data.origin,
          projectId,
          stage: data.origin === "project_stage" ? data.stage : null,
          lines: data.lines.length,
          assigneeId,
        },
      });
      if (assigneeId) {
        await giveBuyerTask(
          tx,
          ctx,
          {
            id,
            number,
            assigneeId,
            firstItem: data.lines[0]!.name,
            neededBy: data.neededBy ?? null,
            projectId,
            elevatorId: null,
          },
          deps,
        );
      }
      await emit(tx, ctx, {
        type: REQUEST_CREATED,
        aggregateType: "purchase_request",
        aggregateId: id,
        payload: {
          requestId: id,
          number,
          originType: data.origin,
          originId,
          projectId,
          elevatorId: null,
          requestedBy: by,
        },
      });
      return number;
    }),
  );
  return { id, number };
}

export async function markOrdered(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof markOrderedSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = markOrderedSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const row = await lockRequest(tx, data.id);
    assertVersion(row, data.version);
    if (row.status !== "new") throw new Conflict("request_not_new");
    await assertSafeToOrder(tx, ctx, row.id);
    const { quoteId, supplierId } = await settleQuotes(
      tx,
      ctx,
      row.id,
      data.supplierId ?? null,
      by,
      at,
    );
    if (supplierId) {
      // Held until commit, so the supplier can't be archived under the order.
      const s = await selectSupplier(tx, supplierId, { lock: "share" });
      if (!s) throw new Conflict("unknown_supplier", [{ path: "supplierId", code: "unknown" }]);
      if (s.archivedAt) {
        throw new Conflict("supplier_archived", [
          { path: "supplierId", code: "supplier_archived" },
        ]);
      }
    }
    const set = {
      status: "ordered" as const,
      supplierId,
      orderReference: data.orderReference,
      expectedOn: data.expectedOn ?? null,
      orderedBy: by,
      orderedAt: at,
    };
    await updateRequestRow(tx, row.id, set, by, at);
    await recordAudit(tx, ctx, {
      action: "procurement.request.order",
      entityType: "purchase_request",
      entityId: row.id,
      before: { status: row.status },
      after: {
        status: set.status,
        supplierId: set.supplierId,
        orderReference: set.orderReference,
        expectedOn: set.expectedOn,
        quoteId,
      },
    });
  });
}

export async function receiveLines(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof receiveLinesSchema>,
  deps: Deps = {},
): Promise<{ status: RequestStatus }> {
  authorize(ctx, MANAGE);
  const data = receiveLinesSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    const row = await lockRequest(tx, data.id);
    assertVersion(row, data.version);
    const lines = await selectLines(tx, row.id);
    const result = receive(
      row.status as RequestStatus,
      lines.map((l) => ({
        id: l.id,
        quantity: l.quantityOrdered ?? l.quantity,
        received: l.quantityReceived,
      })),
      data.lines,
    );
    if (!result.ok) {
      const errors =
        "lineId" in result ? [{ path: `lines.${result.lineId}`, code: result.code }] : undefined;
      throw new Conflict(result.code, errors);
    }
    const changed = result.lines.filter((l) => l.added !== "0");
    for (const l of changed) await setLineReceived(tx, l.id, l.received);
    const complete = result.status === "received";
    await updateRequestRow(
      tx,
      row.id,
      { status: result.status, receivedAt: complete ? at : null },
      by,
      at,
    );
    await recordAudit(tx, ctx, {
      action: "procurement.request.receive",
      entityType: "purchase_request",
      entityId: row.id,
      before: { status: row.status },
      after: {
        status: result.status,
        lines: changed.map((l) => ({ lineId: l.id, added: l.added, received: l.received })),
      },
    });
    await emit(tx, ctx, {
      type: GOODS_RECEIVED,
      aggregateType: "purchase_request",
      aggregateId: row.id,
      payload: {
        requestId: row.id,
        number: row.number,
        projectId: row.projectId,
        complete,
        receivedBy: by,
      },
    });
    if (complete) await closeBuyerTasks(tx, ctx, row.id, "done", deps);
    // The requester hears that their goods arrived (not about their own receipt).
    if (row.requestedBy !== by && can(ctx, READ)) {
      await notifyUsers(tx, ctx, {
        template: complete ? "procurement.goods.received" : "procurement.goods.partial",
        userIds: [row.requestedBy],
        data: { requestId: row.id, number: row.number },
      });
    }
    return { status: result.status };
  });
}

export async function cancelRequest(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof cancelRequestSchema>,
  deps: Deps = {},
): Promise<void> {
  // procurement.manage cancels any request; a requester may withdraw their own new one.
  if (!can(ctx, MANAGE)) authorize(ctx, CREATE);
  const data = cancelRequestSchema.parse(input);
  const manager = can(ctx, MANAGE);
  const by = actingUser(ctx, manager ? MANAGE : CREATE);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const row = await lockRequest(tx, data.id);
    if (!manager) {
      // Someone else's request is not theirs to see here; their own only while new.
      if (row.requestedBy !== by) throw new NotFound();
      if (row.status !== "new") throw new Forbidden();
    }
    assertVersion(row, data.version);
    if (!canCancel(row.status as RequestStatus)) throw new Conflict("request_not_cancellable");
    await updateRequestRow(
      tx,
      row.id,
      { status: "cancelled", cancelReason: data.reason, cancelledBy: by, cancelledAt: at },
      by,
      at,
    );
    await recordAudit(tx, ctx, {
      action: "procurement.request.cancel",
      entityType: "purchase_request",
      entityId: row.id,
      before: { status: row.status },
      after: { status: "cancelled", reason: data.reason },
    });
    await closeBuyerTasks(tx, ctx, row.id, "cancelled", deps);
    await emit(tx, ctx, {
      type: REQUEST_CANCELLED,
      aggregateType: "purchase_request",
      aggregateId: row.id,
      payload: {
        requestId: row.id,
        number: row.number,
        projectId: row.projectId,
        originType: row.originType,
        originId: row.originId,
      },
    });
  });
}

/**
 * Names who buys an open request, or clears it (CRM revision 2 PR G): the
 * new buyer gets the task, the previous buyer's open task is cancelled.
 */
export async function setRequestBuyer(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof setRequestBuyerSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = setRequestBuyerSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const row = await lockRequest(tx, data.id);
    assertVersion(row, data.version);
    if (row.status === "received" || row.status === "cancelled") {
      throw new Conflict("request_closed");
    }
    if (row.assigneeId === data.assigneeId) return;
    if (data.assigneeId) await assertBuyer(tx, ctx, data.assigneeId);
    await updateRequestRow(tx, row.id, { assigneeId: data.assigneeId }, by, at);
    await recordAudit(tx, ctx, {
      action: "procurement.request.buyer",
      entityType: "purchase_request",
      entityId: row.id,
      before: { assigneeId: row.assigneeId },
      after: { assigneeId: data.assigneeId },
    });
    if (data.assigneeId) {
      const [first] = await selectLines(tx, row.id);
      await giveBuyerTask(
        tx,
        ctx,
        {
          id: row.id,
          number: row.number,
          assigneeId: data.assigneeId,
          firstItem: first?.name ?? row.number,
          neededBy: row.neededBy,
          projectId: row.projectId,
          elevatorId: row.elevatorId,
        },
        deps,
      );
    } else {
      await closeBuyerTasks(tx, ctx, row.id, "cancelled", deps);
    }
  });
}

export async function listRequests(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof listRequestsSchema> = {},
): Promise<PurchaseRequestListItem[]> {
  authorize(ctx, READ);
  const data = listRequestsSchema.parse(input);
  return selectRequests(db, data);
}

export interface PurchaseRequestDetail {
  request: PurchaseRequest;
  lines: PurchaseRequestLine[];
  supplierName: string | null;
  /** Photos and files that show what to buy (verified ones, CRM revision 1, remark 2). */
  files: FileSummary[];
  /** Declarations of conformity of its safety parts (ADR-106 step 1b). */
  certificates: LineCertificate[];
}

/**
 * Files of purchase requests (a spare part's photos, handed over from
 * servicing). Nothing is uploaded straight here yet: no upload permission.
 */
export const PROCUREMENT_FILES: Pick<UploadPolicy, "ownerModule"> = { ownerModule: "procurement" };

/**
 * Reads who holds procurement.manage, and nothing else (as telegram's reply
 * reader does): identity lists holders only to someone who holds the right.
 */
function buyersReader(ctx: ActorContext) {
  return systemActor("worker:procurement.buyers", [MANAGE], { requestId: ctx.requestId });
}

/**
 * The people who buy (holders of procurement.manage), for the "Responsible"
 * choice when a part is approved (CRM revision 1, remark 2). Anyone who may
 * ask for a purchase may see who buys; the lookup itself runs as the system,
 * since the asker need not hold procurement.manage.
 */
export async function listBuyers(
  db: DbExecutor,
  ctx: ActorContext,
): Promise<{ id: string; name: string }[]> {
  // Who asks for a purchase, or who buys (to hand a request to a colleague).
  if (!can(ctx, MANAGE)) authorize(ctx, CREATE);
  const staff = await listStaff(db, buyersReader(ctx), { permission: MANAGE });
  return staff.map((s) => ({ id: s.id, name: s.name }));
}

export async function getRequest(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof requestIdSchema>,
): Promise<PurchaseRequestDetail> {
  authorize(ctx, READ);
  const { id } = requestIdSchema.parse(input);
  const request = await selectRequest(db, id);
  if (!request) throw new NotFound();
  const [lines, supplierRow, fileIds] = await Promise.all([
    selectLines(db, id),
    request.supplierId ? selectSupplier(db, request.supplierId) : undefined,
    selectRequestFileIds(db, id),
  ]);
  const files = await describeFiles(
    db,
    ctx,
    { fileIds },
    { ownerModule: PROCUREMENT_FILES.ownerModule, permission: READ },
  );
  const certificates = await certificatesOf(
    db,
    ctx,
    lines.map((l) => l.id),
  );
  return { request, lines, supplierName: supplierRow?.name ?? null, files, certificates };
}

const createdPayload = z.object({
  requestId: z.uuid(),
  number: z.string().regex(/^CA-[0-9]{4,}$/),
  requestedBy: z.uuid(),
});

/**
 * Worker side of a new request (`procurement.notify-created`): tells the
 * people who order (procurement.manage), except the requester, once per
 * event. Runs as the worker because the requester may not list who orders.
 */
export async function notifyRequestCreated(
  db: Db,
  ctx: ActorContext,
  job: { eventId: string; payload: unknown },
): Promise<"notified" | "duplicate"> {
  authorize(ctx, MANAGE);
  const data = createdPayload.parse(job.payload);
  return db.transaction(async (tx) => {
    if (!(await markProcessed(tx, NOTIFY_CREATED_SUBSCRIBER, job.eventId))) return "duplicate";
    const holders = await listPermissionHolders(tx, ctx, { permission: MANAGE });
    await notifyUsers(tx, ctx, {
      template: "procurement.request.created",
      userIds: holders.filter((id) => id !== data.requestedBy),
      data: { requestId: data.requestId, number: data.number },
    });
    return "notified";
  });
}

const partPayload = z.object({
  sparePartId: z.uuid(),
  elevatorId: z.uuid(),
  partName: z.string().trim().min(1).max(200),
  partCode: z.string().trim().max(100).nullish(),
  quantity: z.string().regex(/^[0-9]{1,9}(\.[0-9]{1,3})?$/),
  unit: z.string().trim().min(1).max(20),
  requestedBy: z.uuid(),
  // CRM revision 1, remark 2 (absent on events from before it).
  assigneeId: z.uuid().nullish(),
  referenceUrl: z
    .url({ protocol: /^https?$/ })
    .max(500)
    .nullish()
    .catch(null),
  fileIds: z.array(z.uuid()).max(50).default([]),
});

/**
 * Worker side of "order through procurement" (`procurement.from-spare-part`):
 * makes the request on the sender's behalf, with their permissions as they
 * are now. Once per event, and one live request per part (approving twice
 * orders once). `ctx` is null when the sender is gone; then, as when they
 * lost procurement.request.create, nothing is made and the worker audits why.
 */
export async function createRequestFromSparePart(
  db: Db,
  worker: ActorContext,
  sender: ActorContext | null,
  job: { eventId: string; payload: unknown },
  deps: Deps = {},
): Promise<"created" | "duplicate" | "already_requested" | "not_allowed"> {
  authorize(worker, READ);
  const part = partPayload.parse(job.payload);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    if (!(await markProcessed(tx, FROM_SPARE_PART_SUBSCRIBER, job.eventId))) return "duplicate";
    if (!sender || !can(sender, CREATE)) {
      await recordAudit(tx, worker, {
        action: "procurement.request.skip",
        entityType: "spare_part_charge",
        entityId: part.sparePartId,
        after: { reason: "sender_not_allowed", requestedBy: part.requestedBy },
      });
      return "not_allowed";
    }
    if (await selectLiveRequestForPart(tx, part.sparePartId)) return "already_requested";
    const id = newId();
    const number = await nextRequestNumber(tx);
    const by = actingUser(sender, CREATE);
    // Only someone who buys can be responsible; anyone else is left out (and audited below).
    const buyers = part.assigneeId
      ? await listPermissionHolders(tx, buyersReader(worker), { permission: MANAGE })
      : [];
    const assigneeId = part.assigneeId && buyers.includes(part.assigneeId) ? part.assigneeId : null;
    await insertRequest(
      tx,
      {
        id,
        number,
        originType: "spare_part",
        originId: part.sparePartId,
        projectId: null,
        elevatorId: part.elevatorId,
        note: null,
        neededBy: null,
        status: "new",
        requestedBy: by,
        assigneeId,
        referenceUrl: part.referenceUrl ?? null,
        createdAt: at,
        updatedBy: by,
        updatedAt: at,
      },
      [
        {
          id: newId(),
          requestId: id,
          position: 1,
          name: part.partName,
          code: part.partCode ?? null,
          quantity: part.quantity,
          unit: part.unit,
        },
      ],
    );
    // The part's photos come along: procurement owns them from now on (still
    // readable by whoever approves parts, composition fileAccess). A file
    // not yet checked stays with the part.
    const moved: string[] = await transferFiles(
      tx,
      sender,
      { fileIds: part.fileIds, from: "servicing", to: PROCUREMENT_FILES.ownerModule },
      "servicing.parts.approve",
    ).catch((error: unknown) => {
      // The sender no longer approves parts: the request is made without the photos.
      if (error instanceof Forbidden) return [];
      throw error;
    });
    await insertRequestFiles(
      tx,
      id,
      part.fileIds.filter((f) => moved.includes(f)),
    );
    await recordAudit(tx, sender, {
      action: "procurement.request.create",
      entityType: "purchase_request",
      entityId: id,
      before: null,
      after: {
        number,
        origin: "spare_part",
        sparePartId: part.sparePartId,
        lines: 1,
        assigneeId,
        referenceUrl: part.referenceUrl ?? null,
        files: moved.length,
        ...(part.assigneeId && !assigneeId ? { assigneeDropped: part.assigneeId } : {}),
      },
    });
    await emit(tx, sender, {
      type: REQUEST_CREATED,
      aggregateType: "purchase_request",
      aggregateId: id,
      payload: {
        requestId: id,
        number,
        originType: "spare_part",
        originId: part.sparePartId,
        projectId: null,
        elevatorId: part.elevatorId,
        requestedBy: by,
      },
    });
    if (assigneeId) {
      await giveBuyerTask(
        tx,
        sender,
        {
          id,
          number,
          assigneeId,
          firstItem: part.partName,
          neededBy: null,
          projectId: null,
          elevatorId: part.elevatorId,
        },
        deps,
      );
    }
    return "created";
  });
}
