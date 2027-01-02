import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize } from "@/platform/actor";
import type { Db, Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, NotFound, PeriodLocked } from "@/platform/problem";

import { actKey } from "../act-key";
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
import { dueContract } from "./compute-month";
import { actingUser } from "./generate";

const MANUAL = "billing.statement.manual_line" as const;
const GENERATE = "billing.statement.generate" as const;

export interface ChangedCharge {
  chargeId: string;
  /** "YYYY-MM". */
  month: string;
  contractId: string;
  /** `actKey`s of the acts it is on: the ones to generate again. */
  acts: string[];
}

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
): Promise<ChangedCharge> {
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
    if (target.split) throw new Conflict("act_split_already");
    if ((await selectPeriodStatus(tx, target.periodMonth)) === "closed") throw new PeriodLocked();
    const month = target.periodMonth.slice(0, 7);
    const contract = await dueContract(tx, ctx, month, target.contractId);
    const onAct = contract?.units.some(
      (u) =>
        u.elevatorId === data.elevatorId &&
        (target.buildingId === null || u.building.id === target.buildingId),
    );
    if (!onAct) {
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
    return {
      chargeId,
      month,
      contractId: target.contractId,
      acts: [actKey(target.contractId, target.buildingId)],
    };
  });
}

export async function removeManualCharge(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof removeManualChargeSchema>,
  deps: { now?: () => Date } = {},
): Promise<ChangedCharge> {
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
    const month = charge.periodMonth.slice(0, 7);
    const contract = await dueContract(tx, ctx, month, charge.contractId);
    const buildingId = contract?.units.find((u) => u.elevatorId === charge.elevatorId)?.building.id;
    // Its elevator may have left the contract: then any of its acts may hold the line.
    const rows = (await selectMonthStatements(tx, charge.periodMonth, [charge.contractId])).filter(
      (s) => s.buildingId === null || !buildingId || s.buildingId === buildingId,
    );
    const row = rows.find((s) => s.draft || s.live) ?? rows[0];
    for (const s of rows) {
      await flag(tx, {
        statementId: s.id,
        hasDraft: s.draft !== null,
        liveVersionId: s.live?.id ?? null,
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
    const acts = rows
      .filter((s) => s.draft || s.live)
      .map((s) => actKey(s.contractId, s.buildingId));
    return { chargeId, month, contractId: charge.contractId, acts };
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
