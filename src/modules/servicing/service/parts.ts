import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize, can, type PermissionCode } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { lineWithinLimit } from "@/platform/money";
import { emit } from "@/platform/outbox";
import { Conflict, NotFound, PeriodLocked } from "@/platform/problem";

import { insertSparePart, selectSparePart, updateSparePart } from "../db/records";
import { approveSparePartSchema, recordSparePartSchema, rejectSparePartSchema } from "../schemas";
import { actingUserId, assertOpenFrom, type Deps, mapConflicts, nowOf } from "./common";

/**
 * Spare parts installed on an elevator (docs/DATABASE.md section 4). A
 * request needs no lock (it bills nothing) and keeps a price only from
 * someone who may see prices; approval needs a price and
 * bills the part in its install month, or, when that month is already
 * closed, in the current month (`bill_in_month`), never in a closed one.
 */
const WRITE = "servicing.parts.write" satisfies PermissionCode;
const APPROVE = "servicing.parts.approve" satisfies PermissionCode;

const monthOf = (day: string) => `${day.slice(0, 7)}-01`;

export async function recordSparePart(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof recordSparePartSchema>,
  deps: Deps = {},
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
      await recordAudit(tx, ctx, {
        action: "servicing.part.record",
        entityType: "spare_part_charge",
        entityId: id,
        after: { ...data, unitPriceBani: price?.toString() ?? null },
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
  return db.transaction(async (tx) => {
    const part = await selectSparePart(tx, data.sparePartId);
    if (!part) throw new NotFound();
    if (part.status !== "requested") throw new Conflict("part_not_requested");
    const price = data.unitPriceBani ?? part.unitPriceBani;
    if (price === null || price === undefined) {
      throw new Conflict("price_required", [{ path: "unitPriceBani", code: "price_required" }]);
    }
    if (!lineWithinLimit(part.quantity, price)) {
      throw new Conflict("line_too_large", [{ path: "unitPriceBani", code: "lineTooLarge" }]);
    }
    let billInMonth: string | null = null;
    // A part that is not billable (warranty, covered by the fee) bills nothing: no lock.
    if (part.billable) {
      try {
        await assertOpenFrom(tx, deps, part.installedOn);
      } catch (error) {
        if (!(error instanceof PeriodLocked)) throw error;
        // The install month was billed already: bill it now, if this month is open.
        billInMonth = monthOf(todayInChisinau(nowOf(deps)));
        await assertOpenFrom(tx, deps, billInMonth);
      }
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
      after: { status: "approved", unitPriceBani: price.toString(), billInMonth },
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
