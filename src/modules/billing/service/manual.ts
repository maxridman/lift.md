import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { getBillableUnits } from "@/modules/register";
import { type ActorContext, authorize } from "@/platform/actor";
import type { Db, Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, NotFound, PeriodLocked } from "@/platform/problem";

import {
  insertManualCharge,
  markManualChargeRemoved,
  selectManualChargeForUpdate,
} from "../db/manual";
import { type CorrectionTarget, selectCorrectionTarget } from "../db/period";
import {
  lockPeriodsExclusive,
  selectMonthStatements,
  selectPeriodStatus,
  setStatementFlags,
} from "../db/statements";
import { addManualChargeSchema, removeManualChargeSchema } from "../schemas";
import { actingUser } from "./generate";

const MANUAL = "billing.statement.manual_line" as const;
const GENERATE = "billing.statement.generate" as const;

/**
 * Manual lines (M2 phase 9, ARCHITECTURE 5.6): an accountant adds work the
 * engine can't know about, with a reason. The charge is an engine input for
 * the contract's month, so generation keeps it and the inputs hash covers
 * it: a draft is flagged for regeneration, an approved statement becomes
 * stale and needs a correction. Needs the manual-line and generate
 * permissions, and an open month.
 */
export async function addManualCharge(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof addManualChargeSchema>,
  deps: { now?: () => Date } = {},
): Promise<{ chargeId: string; month: string }> {
  authorize(ctx, MANUAL);
  authorize(ctx, GENERATE);
  const data = addManualChargeSchema.parse(input);
  const by = actingUser(ctx, MANUAL);
  const now = (deps.now ?? (() => new Date()))();
  return db.transaction(async (tx) => {
    await lockPeriodsExclusive(tx);
    const target = await selectCorrectionTarget(tx, data.statementId);
    if (!target) throw new NotFound();
    // A milestone statement bills a fixed contract amount (M8, ADR-061): it is
    // not recomputed and takes no extra charges.
    if (target.source === "milestone") throw new Conflict("milestone_statement");
    if ((await selectPeriodStatus(tx, target.periodMonth)) === "closed") throw new PeriodLocked();
    const month = target.periodMonth.slice(0, 7);
    const [contract] = await getBillableUnits(tx, ctx, {
      month,
      contractIds: [target.contractId],
    });
    if (!contract?.units.some((u) => u.elevatorId === data.elevatorId)) {
      throw new Conflict("elevator_not_on_contract", [
        { path: "elevatorId", code: "elevator_not_on_contract" },
      ]);
    }
    const chargeId = newId();
    await insertManualCharge(tx, {
      id: chargeId,
      contractId: target.contractId,
      periodMonth: target.periodMonth,
      elevatorId: data.elevatorId,
      description: data.description,
      quantity: data.quantity,
      unit: data.unit,
      unitPriceBani: data.unitPriceBani,
      reason: data.reason,
      createdBy: by,
      createdAt: now,
    });
    await flag(tx, target);
    await recordAudit(tx, ctx, {
      action: "billing.manual_charge.add",
      entityType: "statement",
      entityId: target.statementId,
      before: null,
      after: {
        chargeId,
        elevatorId: data.elevatorId,
        description: data.description,
        quantity: data.quantity,
        unit: data.unit,
        unitPriceBani: String(data.unitPriceBani),
      },
      reason: data.reason,
    });
    return { chargeId, month };
  });
}

export async function removeManualCharge(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof removeManualChargeSchema>,
  deps: { now?: () => Date } = {},
): Promise<{ chargeId: string; month: string }> {
  authorize(ctx, MANUAL);
  authorize(ctx, GENERATE);
  const { chargeId, reason } = removeManualChargeSchema.parse(input);
  const by = actingUser(ctx, MANUAL);
  const now = (deps.now ?? (() => new Date()))();
  return db.transaction(async (tx) => {
    await lockPeriodsExclusive(tx);
    const charge = await selectManualChargeForUpdate(tx, chargeId);
    if (!charge) throw new NotFound();
    if (charge.removedAt) throw new Conflict("already_removed");
    if ((await selectPeriodStatus(tx, charge.periodMonth)) === "closed") throw new PeriodLocked();
    await markManualChargeRemoved(tx, chargeId, by, now, reason);
    const [row] = await selectMonthStatements(tx, charge.periodMonth, [charge.contractId]);
    if (row) {
      await flag(tx, {
        statementId: row.id,
        hasDraft: row.draft !== null,
        liveVersionId: row.live?.id ?? null,
      });
    }
    await recordAudit(tx, ctx, {
      action: "billing.manual_charge.remove",
      entityType: "statement",
      entityId: row?.id ?? charge.contractId,
      before: {
        chargeId,
        description: charge.description,
        unitPriceBani: String(charge.unitPriceBani),
      },
      after: null,
      reason,
    });
    return { chargeId, month: charge.periodMonth.slice(0, 7) };
  });
}

/** A draft needs regeneration; an approved statement no longer matches its inputs. */
async function flag(
  tx: Tx,
  s: Pick<CorrectionTarget, "statementId" | "hasDraft" | "liveVersionId">,
): Promise<void> {
  if (s.hasDraft) await setStatementFlags(tx, [s.statementId], { needsRegeneration: true });
  else if (s.liveVersionId) await setStatementFlags(tx, [s.statementId], { inputsStale: true });
}
