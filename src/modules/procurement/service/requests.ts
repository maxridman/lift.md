import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { listPermissionHolders } from "@/modules/identity";
import { notifyUsers } from "@/modules/notifications";
import { getProject } from "@/modules/projects";
import { actingUser, type ActorContext, authorize, can } from "@/platform/actor";
import { type Db, type DbExecutor, postgresError, type Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit, markProcessed } from "@/platform/outbox";
import { Conflict, Forbidden, NotFound } from "@/platform/problem";

import {
  insertRequest,
  nextRequestNumber,
  type RequestLineRow,
  type RequestListRow,
  type RequestRow,
  selectLines,
  selectLiveRequestForPart,
  selectRequest,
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
} from "../schemas";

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
      await insertRequest(
        tx,
        {
          id,
          number,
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
        },
      });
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
    if (data.supplierId) {
      // Held until commit, so the supplier can't be archived under the order.
      const s = await selectSupplier(tx, data.supplierId, { lock: "share" });
      if (!s) throw new Conflict("unknown_supplier", [{ path: "supplierId", code: "unknown" }]);
      if (s.archivedAt) {
        throw new Conflict("supplier_archived", [
          { path: "supplierId", code: "supplier_archived" },
        ]);
      }
    }
    const set = {
      status: "ordered" as const,
      supplierId: data.supplierId ?? null,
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
      lines.map((l) => ({ id: l.id, quantity: l.quantity, received: l.quantityReceived })),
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
  const [lines, supplierRow] = await Promise.all([
    selectLines(db, id),
    request.supplierId ? selectSupplier(db, request.supplierId) : undefined,
  ]);
  return { request, lines, supplierName: supplierRow?.name ?? null };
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
    await recordAudit(tx, sender, {
      action: "procurement.request.create",
      entityType: "purchase_request",
      entityId: id,
      before: null,
      after: { number, origin: "spare_part", sparePartId: part.sparePartId, lines: 1 },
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
    return "created";
  });
}
