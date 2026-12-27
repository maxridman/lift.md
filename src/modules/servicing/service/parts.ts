import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { assertAttachable, describeFiles } from "@/modules/documents";
import { type ActorContext, authorize, can, type PermissionCode } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import type { Db, DbExecutor, Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { lineWithinLimit } from "@/platform/money";
import { emit } from "@/platform/outbox";
import { Conflict, NotFound, PeriodLocked } from "@/platform/problem";

import {
  insertPartFiles,
  insertSparePart,
  selectLinkedLogFiles,
  selectLinkedPartFiles,
  selectPartFiles,
  selectSparePart,
  updateSparePart,
} from "../db/records";
import {
  approveSparePartSchema,
  linkProcurementSchema,
  priceSparePartSchema,
  recordSparePartSchema,
  rejectSparePartSchema,
  sparePartIdSchema,
} from "../schemas";
import { actingUserId, assertOpenFrom, type Deps, mapConflicts, nowOf } from "./common";
import { SERVICING_MEDIA } from "./log";

/**
 * Spare parts installed on an elevator (docs/DATABASE.md section 4). A
 * request needs no lock (it bills nothing) and keeps a price only from
 * someone who may see prices; approval needs a price and
 * bills the part in its install month, or, when that month is already
 * closed, in the current month (`bill_in_month`), never in a closed one.
 */
const WRITE = "servicing.parts.write" satisfies PermissionCode;
const ORDER = "procurement.request.create" satisfies PermissionCode;

/** Asks procurement to buy an approved part; the worker makes the request on the sender's behalf. */
export const PART_PROCUREMENT_REQUESTED = "servicing.spare_part.procurement_requested.v1";
export const LINK_PROCUREMENT_SUBSCRIBER = "servicing.link-procurement";
const APPROVE = "servicing.parts.approve" satisfies PermissionCode;
/** The accountant prices a part approved without one (ADR-074): who generates statements. */
const PRICE = "billing.statement.generate" satisfies PermissionCode;

const monthOf = (day: string) => `${day.slice(0, 7)}-01`;

export async function recordSparePart(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof recordSparePartSchema>,
  deps: Deps & {
    /**
     * Photos the caller already handed to servicing in this transaction (a
     * confirmed Telegram report's media, documents `transferFiles`): they
     * show the part and go on to its purchase request (ADR-074, remark 2).
     */
    transferredFileIds?: readonly string[];
  } = {},
): Promise<{ id: string }> {
  authorize(ctx, WRITE);
  const data = recordSparePartSchema.parse(input);
  const by = actingUserId(ctx, WRITE);
  // Prices are money: only someone who may see or approve them sets one (SECURITY section 2).
  const price = can(ctx, "billing.read") || can(ctx, APPROVE) ? (data.unitPriceBani ?? null) : null;
  const id = newId();
  await mapConflicts(() =>
    db.transaction(async (tx) => {
      await insertSparePart(tx, {
        id,
        elevatorId: data.elevatorId,
        installedOn: data.installedOn,
        partName: data.partName,
        partCode: data.partCode ?? null,
        quantity: data.quantity,
        unit: data.unit,
        unitPriceBani: price,
        billable: data.billable,
        createdBy: by,
        createdAt: nowOf(deps),
        updatedAt: nowOf(deps),
      });
      const transferred = [...new Set(deps.transferredFileIds ?? [])];
      await assertServicingFiles(tx, ctx, transferred, WRITE);
      await insertPartFiles(tx, id, transferred);
      await recordAudit(tx, ctx, {
        action: "servicing.part.record",
        entityType: "spare_part_charge",
        entityId: id,
        after: {
          ...data,
          unitPriceBani: price?.toString() ?? null,
          ...(transferred.length > 0 ? { transferredFileIds: transferred } : {}),
        },
      });
    }),
  );
  return { id };
}

export async function approveSparePart(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof approveSparePartSchema>,
  deps: Deps = {},
): Promise<{ billInMonth: string | null }> {
  authorize(ctx, APPROVE);
  const data = approveSparePartSchema.parse(input);
  const by = actingUserId(ctx, APPROVE);
  // Only someone who may order sends the part on; otherwise the switch is off.
  const order = data.orderThroughProcurement && can(ctx, ORDER);
  return db.transaction(async (tx) => {
    const part = await selectSparePart(tx, data.sparePartId);
    if (!part) throw new NotFound();
    if (part.status !== "requested") throw new Conflict("part_not_requested");
    // No price yet is fine: the accountant sets it later, and it bills then (ADR-074).
    const price = data.unitPriceBani ?? part.unitPriceBani ?? null;
    if (price !== null && !lineWithinLimit(part.quantity, price)) {
      throw new Conflict("line_too_large", [{ path: "unitPriceBani", code: "lineTooLarge" }]);
    }
    // A part that is not billable (warranty, covered by the fee) bills nothing: no lock.
    const billInMonth = part.billable && price !== null ? await billingMonth(tx, deps, part) : null;
    const extra = [...new Set(data.fileIds)];
    if (extra.length > 0) {
      // Only the approver's own, not rejected uploads for servicing (NotFound otherwise).
      await assertAttachable(tx, ctx, { fileIds: extra }, SERVICING_MEDIA);
      // A file already in a visit stays there: it would leave the lift's history with the order.
      const linked = [
        ...(await selectLinkedPartFiles(tx, extra)),
        ...(await selectLinkedLogFiles(tx, extra)),
      ];
      if (linked.length > 0) throw new Conflict("file_already_linked");
      const held = await selectPartFiles(tx, [part.id]);
      await insertPartFiles(tx, part.id, extra, held.length);
    }
    await updateSparePart(tx, part.id, {
      status: "approved",
      unitPriceBani: price,
      approvedBy: by,
      approvedAt: nowOf(deps),
      billInMonth,
    });
    await recordAudit(tx, ctx, {
      action: "servicing.part.approve",
      entityType: "spare_part_charge",
      entityId: part.id,
      before: { status: part.status, unitPriceBani: part.unitPriceBani?.toString() ?? null },
      after: {
        status: "approved",
        unitPriceBani: price?.toString() ?? null,
        billInMonth,
        orderThroughProcurement: order,
        ...(order
          ? { assigneeId: data.assigneeId ?? null, referenceUrl: data.referenceUrl ?? null }
          : {}),
        ...(extra.length > 0 ? { fileIds: extra } : {}),
      },
    });
    if (order) {
      await askProcurement(tx, ctx, part, by, {
        assigneeId: data.assigneeId ?? null,
        referenceUrl: data.referenceUrl ?? null,
      });
    }
    if (part.billable && price !== null) {
      await emit(tx, ctx, {
        type: "servicing.spare_part.approved.v1",
        aggregateType: "spare_part_charge",
        aggregateId: part.id,
        payload: {
          sparePartId: part.id,
          elevatorId: part.elevatorId,
          month: billInMonth ?? monthOf(part.installedOn),
        },
      });
    }
    return { billInMonth };
  });
}

export async function rejectSparePart(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof rejectSparePartSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, APPROVE);
  const data = rejectSparePartSchema.parse(input);
  const by = actingUserId(ctx, APPROVE);
  await db.transaction(async (tx) => {
    const part = await selectSparePart(tx, data.sparePartId);
    if (!part) throw new NotFound();
    if (part.status !== "requested") throw new Conflict("part_not_requested");
    await updateSparePart(tx, part.id, {
      status: "rejected",
      rejectedBy: by,
      rejectedAt: nowOf(deps),
    });
    await recordAudit(tx, ctx, {
      action: "servicing.part.reject",
      entityType: "spare_part_charge",
      entityId: part.id,
      before: { status: part.status },
      after: { status: "rejected" },
      reason: data.reason,
    });
  });
}

type PartRow = NonNullable<Awaited<ReturnType<typeof selectSparePart>>>;

/**
 * The month an approved, priced billable part bills in: its install month,
 * or when that is closed the quarterly statement still open over it, else the
 * current month (never a closed month).
 */
async function billingMonth(tx: Tx, deps: Deps, part: PartRow): Promise<string | null> {
  try {
    await assertOpenFrom(tx, deps, part.installedOn);
    return null;
  } catch (error) {
    if (!(error instanceof PeriodLocked)) throw error;
    const now = monthOf(todayInChisinau(nowOf(deps)));
    const late = await deps.periodLock?.lateBillingMonth?.(tx, {
      elevatorId: part.elevatorId,
      installedOn: part.installedOn,
      currentMonth: now,
    });
    if (late) return late;
    await assertOpenFrom(tx, deps, now);
    return now;
  }
}

/** Files handed to servicing in this transaction: servicing's verified files that no part holds. */
async function assertServicingFiles(
  tx: Tx | DbExecutor,
  ctx: ActorContext,
  fileIds: readonly string[],
  permission: PermissionCode,
) {
  if (fileIds.length === 0) return;
  const owned = await describeFiles(tx, ctx, { fileIds }, { ownerModule: "servicing", permission });
  if (owned.length !== fileIds.length) throw new NotFound();
  if ((await selectLinkedPartFiles(tx, fileIds)).length > 0) {
    throw new Conflict("file_already_linked");
  }
}

/**
 * Sets the price of a part approved without one (the accountant, ADR-074,
 * remark 2). Once only: a price set is changed by a statement correction,
 * not here. A billable part then bills like one approved with its price.
 */
export async function priceSparePart(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof priceSparePartSchema>,
  deps: Deps = {},
): Promise<{ billInMonth: string | null }> {
  authorize(ctx, PRICE);
  const data = priceSparePartSchema.parse(input);
  actingUserId(ctx, PRICE);
  return db.transaction(async (tx) => {
    const part = await selectSparePart(tx, data.sparePartId);
    if (!part) throw new NotFound();
    if (part.status !== "approved") throw new Conflict("part_not_approved");
    if (part.unitPriceBani !== null) throw new Conflict("part_already_priced");
    if (!part.billable) throw new Conflict("part_not_billable");
    if (!lineWithinLimit(part.quantity, data.unitPriceBani)) {
      throw new Conflict("line_too_large", [{ path: "unitPriceBani", code: "lineTooLarge" }]);
    }
    const billInMonth = part.billable ? await billingMonth(tx, deps, part) : null;
    await updateSparePart(tx, part.id, { unitPriceBani: data.unitPriceBani, billInMonth });
    await recordAudit(tx, ctx, {
      action: "servicing.part.price",
      entityType: "spare_part_charge",
      entityId: part.id,
      before: { unitPriceBani: null },
      after: { unitPriceBani: data.unitPriceBani.toString(), billInMonth },
    });
    if (part.billable) {
      await emit(tx, ctx, {
        type: "servicing.spare_part.approved.v1",
        aggregateType: "spare_part_charge",
        aggregateId: part.id,
        payload: {
          sparePartId: part.id,
          elevatorId: part.elevatorId,
          month: billInMonth ?? monthOf(part.installedOn),
        },
      });
    }
    return { billInMonth };
  });
}

/** What the approver adds to the order (CRM revision 1, remark 2). */
interface OrderDetails {
  assigneeId: string | null;
  referenceUrl: string | null;
}

/**
 * The event procurement turns into a request (no prices: procurement doesn't
 * see them), with the part's photos, which procurement takes over.
 */
async function askProcurement(
  tx: Tx,
  ctx: ActorContext,
  part: PartRow,
  by: string,
  details: OrderDetails = { assigneeId: null, referenceUrl: null },
) {
  const files = await selectPartFiles(tx, [part.id]);
  await emit(tx, ctx, {
    type: PART_PROCUREMENT_REQUESTED,
    aggregateType: "spare_part_charge",
    aggregateId: part.id,
    payload: {
      sparePartId: part.id,
      elevatorId: part.elevatorId,
      partName: part.partName,
      partCode: part.partCode,
      quantity: part.quantity,
      unit: part.unit,
      requestedBy: by,
      assigneeId: details.assigneeId,
      referenceUrl: details.referenceUrl,
      fileIds: files.map((f) => f.fileId),
    },
  });
}

/**
 * "Send to procurement" for an approved part that has no request yet (M4
 * phase 6). Needs procurement.request.create; the request is made by the
 * worker, so a second click before it exists is refused there, not here.
 */
export async function sendPartToProcurement(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof sparePartIdSchema>,
): Promise<void> {
  // A servicing decision that starts an order: both rights, so a buyer can't
  // order parts of elevators they otherwise don't see.
  authorize(ctx, APPROVE);
  authorize(ctx, ORDER);
  const data = sparePartIdSchema.parse(input);
  const by = actingUserId(ctx, ORDER);
  await db.transaction(async (tx) => {
    const part = await selectSparePart(tx, data.sparePartId);
    if (!part) throw new NotFound();
    if (part.status !== "approved") throw new Conflict("part_not_approved");
    if (part.procurementRequestId) throw new Conflict("part_already_requested");
    await recordAudit(tx, ctx, {
      action: "servicing.part.send_to_procurement",
      entityType: "spare_part_charge",
      entityId: part.id,
      after: { sparePartId: part.id },
    });
    await askProcurement(tx, ctx, part, by);
  });
}

/**
 * Worker side (`servicing.link-procurement`): records which purchase
 * request buys the part. Set once; the same link again is a no-op.
 */
export async function linkProcurementRequest(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof linkProcurementSchema>,
): Promise<"linked" | "unchanged"> {
  authorize(ctx, APPROVE);
  const data = linkProcurementSchema.parse(input);
  return db.transaction(async (tx) => {
    const part = await selectSparePart(tx, data.sparePartId);
    if (!part) throw new NotFound();
    if (part.procurementRequestId === data.requestId) return "unchanged";
    if (part.status !== "approved") throw new Conflict("part_not_approved");
    if (part.procurementRequestId) throw new Conflict("part_already_requested");
    await updateSparePart(tx, part.id, { procurementRequestId: data.requestId });
    await recordAudit(tx, ctx, {
      action: "servicing.part.link_procurement",
      entityType: "spare_part_charge",
      entityId: part.id,
      before: { procurementRequestId: null },
      after: { procurementRequestId: data.requestId },
    });
    return "linked";
  });
}

/**
 * Worker side (`servicing.link-procurement` on a cancelled request): the part
 * forgets the request so it can be sent again. Only the request it holds.
 */
export async function unlinkProcurementRequest(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof linkProcurementSchema>,
): Promise<"unlinked" | "unchanged"> {
  authorize(ctx, APPROVE);
  const data = linkProcurementSchema.parse(input);
  return db.transaction(async (tx) => {
    const part = await selectSparePart(tx, data.sparePartId);
    if (!part) throw new NotFound();
    if (part.procurementRequestId !== data.requestId) return "unchanged";
    await updateSparePart(tx, part.id, { procurementRequestId: null });
    await recordAudit(tx, ctx, {
      action: "servicing.part.unlink_procurement",
      entityType: "spare_part_charge",
      entityId: part.id,
      before: { procurementRequestId: data.requestId },
      after: { procurementRequestId: null },
    });
    return "unlinked";
  });
}
