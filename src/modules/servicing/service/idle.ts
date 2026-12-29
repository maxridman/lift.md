import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize, can, type PermissionCode } from "@/platform/actor";
import type { Db, DbExecutor, Tx } from "@/platform/db/transaction";
import { todayInChisinau } from "@/platform/dates";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { Conflict, NotFound, ValidationFailed } from "@/platform/problem";

import {
  type IdleRow,
  insertIdlePeriod,
  selectIdlePeriod,
  selectStoppedElevatorIds,
  updateIdlePeriod,
} from "../db/records";
import { defaultBillingExclusion, type IdleReason, idleReasonKind } from "../reason-kind";
import {
  confirmIdlePeriodSchema,
  endIdlePeriodSchema,
  latestReturnDay,
  recordIdlePeriodSchema,
  noteIdlePeriodSchema,
  rejectIdlePeriodSchema,
  replaceIdlePeriodSchema,
  setIdleBillingExclusionSchema,
} from "../schemas";
import { actingUserId, assertOpenFrom, type Deps, mapConflicts, nowOf } from "./common";

/**
 * Idle periods (docs/DATABASE.md section 4): [first idle day, return day).
 * Servicing or a technician reports; the head of servicing confirms or
 * rejects (OQ-02). Every change is refused from a closed month on, since it
 * changes what that month billed. A wrong report is rejected, or replaced
 * (reject plus a new report in one step).
 */
const WRITE = "servicing.idle.write" satisfies PermissionCode;
const CONFIRM = "servicing.idle.confirm" satisfies PermissionCode;

type Fields = z.output<typeof recordIdlePeriodSchema>;

async function insertReported(tx: Tx, ctx: ActorContext, data: Fields, deps: Deps, by: string) {
  await assertOpenFrom(tx, deps, data.from);
  const id = newId();
  const affectsFee = data.affectsFee ?? defaultBillingExclusion(data.reason);
  await insertIdlePeriod(tx, {
    id,
    elevatorId: data.elevatorId,
    from: data.from,
    until: data.until ?? null,
    reason: data.reason,
    affectsFee,
    note: data.note ?? null,
    reportedBy: by,
    ...(deps.source ? { source: deps.source.kind, sourceRef: deps.source.ref } : {}),
    createdAt: nowOf(deps),
    updatedAt: nowOf(deps),
  });
  await recordAudit(tx, ctx, {
    action: "servicing.idle.record",
    entityType: "idle_period",
    entityId: id,
    after: { ...data, affectsFee, until: data.until ?? null, note: data.note ?? null },
  });
  return id;
}

export async function recordIdlePeriod(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof recordIdlePeriodSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, WRITE);
  const data = recordIdlePeriodSchema.parse(input);
  // A technician reports what happened, never a stop still to come (Max 2026-12-14).
  if (!can(ctx, CONFIRM) && data.from > todayInChisinau(nowOf(deps))) {
    throw new ValidationFailed([{ path: "from", code: "in_future" }]);
  }
  const by = actingUserId(ctx, WRITE);
  const id = await mapConflicts(() =>
    db.transaction((tx) => insertReported(tx, ctx, data, deps, by)),
  );
  return { id };
}

async function live(tx: Tx, id: string): Promise<IdleRow> {
  const row = await selectIdlePeriod(tx, id);
  if (!row) throw new NotFound();
  return row;
}

/** Records the return to service of an open period. */
export async function endIdlePeriod(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof endIdlePeriodSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WRITE);
  const data = endIdlePeriodSchema.parse(input);
  await mapConflicts(() =>
    db.transaction(async (tx) => {
      const row = await live(tx, data.idlePeriodId);
      if (row.status === "rejected") throw new Conflict("idle_rejected");
      // Max 2026-12-14: the technician on site says when the lift works again,
      // also on a stop the office already confirmed (the billing refresh below
      // follows), never on a day still to come; the head of servicing may plan one.
      // A planned return still ahead is moved to the day given (revise_2, Max
      // 2026-12-15); a return day that has come leaves nothing to end.
      const today = todayInChisinau(nowOf(deps));
      if (row.until !== null && row.until <= today) throw new Conflict("idle_already_ended");
      if (row.until !== null && data.returnedOn >= row.until) {
        throw new ValidationFailed([{ path: "returnedOn", code: "not_before_planned_return" }]);
      }
      if (data.returnedOn <= row.from) {
        throw new ValidationFailed([{ path: "returnedOn", code: "until_before_from" }]);
      }
      if (!can(ctx, CONFIRM) && data.returnedOn > latestReturnDay(row.from, today)) {
        throw new ValidationFailed([{ path: "returnedOn", code: "in_future" }]);
      }
      await assertOpenFrom(tx, deps, data.returnedOn);
      await updateIdlePeriod(tx, row.id, { until: data.returnedOn });
      await recordAudit(tx, ctx, {
        action: "servicing.idle.end",
        entityType: "idle_period",
        entityId: row.id,
        before: { until: row.until },
        after: { until: data.returnedOn },
        ...(data.note ? { reason: data.note } : {}),
      });
      if (row.status === "confirmed") await changed(tx, ctx, row, "ended");
    }),
  );
}

export async function confirmIdlePeriod(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof confirmIdlePeriodSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, CONFIRM);
  const data = confirmIdlePeriodSchema.parse(input);
  const by = actingUserId(ctx, CONFIRM);
  await db.transaction(async (tx) => {
    const row = await live(tx, data.idlePeriodId);
    if (row.status !== "reported") throw new Conflict("idle_not_reported");
    // Checking the start is enough: the lock covers that month and every later one.
    await assertOpenFrom(tx, deps, row.from);
    await updateIdlePeriod(tx, row.id, {
      status: "confirmed",
      confirmedBy: by,
      confirmedAt: nowOf(deps),
    });
    await recordAudit(tx, ctx, {
      action: "servicing.idle.confirm",
      entityType: "idle_period",
      entityId: row.id,
      before: { status: row.status },
      after: { status: "confirmed" },
    });
    await emit(tx, ctx, {
      type: "servicing.idle_period.confirmed.v1",
      aggregateType: "idle_period",
      aggregateId: row.id,
      payload: {
        idlePeriodId: row.id,
        elevatorId: row.elevatorId,
        from: row.from,
        until: row.until,
      },
    });
  });
}

/** Tells billing that a confirmed period changed after confirmation (its drafts may be stale). */
async function changed(
  tx: Tx,
  ctx: ActorContext,
  row: IdleRow,
  change: "ended" | "rejected" | "billing",
) {
  await emit(tx, ctx, {
    type: "servicing.idle_period.changed.v1",
    aggregateType: "idle_period",
    aggregateId: row.id,
    payload: { idlePeriodId: row.id, elevatorId: row.elevatorId, from: row.from, change },
  });
}

/**
 * Switches a stop in or out of billing (CRM revision 1, remark 6). Only the
 * head of servicing decides, on a reported or confirmed stop of an open
 * month. A confirmed stop tells billing its drafts may be stale; setting the
 * value it already has changes nothing.
 */
export async function setIdleBillingExclusion(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof setIdleBillingExclusionSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, CONFIRM);
  const data = setIdleBillingExclusionSchema.parse(input);
  await db.transaction(async (tx) => {
    const row = await live(tx, data.idlePeriodId);
    if (row.status === "rejected") throw new Conflict("idle_rejected");
    if (row.affectsFee === data.excluded) return;
    await assertOpenFrom(tx, deps, row.from);
    await updateIdlePeriod(tx, row.id, { affectsFee: data.excluded });
    await recordAudit(tx, ctx, {
      action: "servicing.idle.billing",
      entityType: "idle_period",
      entityId: row.id,
      before: { affectsFee: row.affectsFee },
      after: { affectsFee: data.excluded },
    });
    if (row.status === "confirmed") await changed(tx, ctx, row, "billing");
  });
}

/**
 * Gives a reported stop its reason after the fact (Telegram bot v2, ADR-091:
 * "Не работает" records the stop at once, the reason comes with the next
 * message). Only the person who reported it, while it is still `reported`;
 * a confirmed stop is the Head of Servicing's.
 */
export async function noteIdlePeriod(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof noteIdlePeriodSchema>,
): Promise<void> {
  authorize(ctx, WRITE);
  const data = noteIdlePeriodSchema.parse(input);
  const by = actingUserId(ctx, WRITE);
  await db.transaction(async (tx) => {
    const row = await live(tx, data.idlePeriodId);
    if (row.status !== "reported" || row.reportedBy !== by) throw new Conflict("idle_not_own");
    await updateIdlePeriod(tx, row.id, { note: data.note });
    await recordAudit(tx, ctx, {
      action: "servicing.idle.note",
      entityType: "idle_period",
      entityId: row.id,
      before: { note: row.note },
      after: { note: data.note },
    });
  });
}

async function reject(tx: Tx, ctx: ActorContext, row: IdleRow, reason: string, deps: Deps) {
  const by = actingUserId(ctx, CONFIRM);
  if (row.status === "rejected") throw new Conflict("idle_rejected");
  await assertOpenFrom(tx, deps, row.from);
  await updateIdlePeriod(tx, row.id, {
    status: "rejected",
    rejectedBy: by,
    rejectedAt: nowOf(deps),
    // A stop is confirmed or rejected, never both (idle_period_confirmed_ck); its confirming stays in the audit log.
    confirmedBy: null,
    confirmedAt: null,
  });
  await recordAudit(tx, ctx, {
    action: "servicing.idle.reject",
    entityType: "idle_period",
    entityId: row.id,
    before: { status: row.status },
    after: { status: "rejected" },
    reason,
  });
  if (row.status === "confirmed") await changed(tx, ctx, row, "rejected");
}

export async function rejectIdlePeriod(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof rejectIdlePeriodSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, CONFIRM);
  const data = rejectIdlePeriodSchema.parse(input);
  await db.transaction(async (tx) =>
    reject(tx, ctx, await live(tx, data.idlePeriodId), data.reason, deps),
  );
}

/** Rejects a wrong report and records the right one in one step; returns the new id. */
export async function replaceIdlePeriod(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof replaceIdlePeriodSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, CONFIRM);
  authorize(ctx, WRITE);
  const data = replaceIdlePeriodSchema.parse(input);
  const by = actingUserId(ctx, WRITE);
  const id = await mapConflicts(() =>
    db.transaction(async (tx) => {
      const row = await live(tx, data.idlePeriodId);
      await reject(tx, ctx, row, data.reason, deps);
      // Keep the Head of Servicing's billing choice when the kind of stop is unchanged.
      const sameKind =
        idleReasonKind(row.reason as IdleReason) === idleReasonKind(data.replacement.reason);
      const affectsFee = data.replacement.affectsFee ?? (sameKind ? row.affectsFee : undefined);
      return insertReported(
        tx,
        ctx,
        { ...data.replacement, affectsFee, elevatorId: row.elevatorId },
        deps,
        by,
      );
    }),
  );
  return { id };
}

/**
 * Lifts stopped today (a reported or confirmed idle period covers today), for
 * the elevator map: it shows them red to everyone who sees the map (ADR-071).
 */
export async function listStoppedElevatorIds(
  db: DbExecutor,
  ctx: ActorContext,
  deps: Deps = {},
): Promise<string[]> {
  authorize(ctx, "register.map.read");
  return selectStoppedElevatorIds(db, todayInChisinau(nowOf(deps)));
}
