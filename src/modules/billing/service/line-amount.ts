import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { setMonthlyFee } from "@/modules/register";
import { type ActorContext, authorize } from "@/platform/actor";
import type { Db, Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, NotFound, PeriodLocked } from "@/platform/problem";

import { actKey } from "../act-key";
import { insertFeeOverride, removeFeeOverride } from "../db/fee-override";
import { selectCorrectionTarget } from "../db/period";
import { lockPeriodsExclusive, selectPeriodStatus } from "../db/statements";
import { changeLineAmountSchema, resetLineAmountSchema } from "../schemas";
import { dueContract } from "./compute-month";
import { actingUser, generatePeriod } from "./generate";
import { isLockedFrom } from "./vat-rules";

const MANUAL = "billing.statement.manual_line" as const;
const GENERATE = "billing.statement.generate" as const;
const FEE = "register.fee.write" as const;

type Deps = { now?: () => Date };

/**
 * Changes the amount of one elevator's fee line on a draft (ADR-104).
 *
 * - `month`: this statement only. The amount is an engine input
 *   (`billing.fee_override`), so generating again keeps it, and stopped days
 *   no longer change it. The contract and later months keep their fee.
 * - `onward`: the contract's monthly fee from this month on (register), so it
 *   also needs `register.fee.write`. An amount set by hand for this month is
 *   dropped, and stopped days reduce the new fee as usual.
 *
 * A quarter's statement (ADR-113) takes only the first: its amount covers three
 * months, while the contract's fee is monthly.
 *
 * The statement is recomputed in the same transaction; other statements of
 * the month are left alone. An approved statement needs a correction first.
 */
export async function changeLineAmount(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof changeLineAmountSchema>,
  deps: Deps = {},
): Promise<{ statementId: string }> {
  authorize(ctx, MANUAL);
  authorize(ctx, GENERATE);
  const data = changeLineAmountSchema.parse(input);
  if (data.scope === "onward") authorize(ctx, FEE);
  const by = actingUser(ctx, MANUAL);
  const now = (deps.now ?? (() => new Date()))();
  return db.transaction(async (tx) => {
    const line = await lockDraftLine(tx, ctx, data);
    // The line is a quarter's amount, the contract's fee a month's: change that on the contract.
    if (line.quarterly && data.scope === "onward") throw new Conflict("quarterly_statement");
    const removed = await removeFeeOverride(
      tx,
      { contractUnitId: data.contractUnitId, monthStart: line.periodMonth },
      { by, at: now, reason: data.reason },
    );
    if (data.scope === "month") {
      await insertFeeOverride(tx, {
        id: newId(),
        contractId: line.contractId,
        contractUnitId: data.contractUnitId,
        periodMonth: line.periodMonth,
        amountBani: data.amountBani,
        reason: data.reason,
        createdBy: by,
        createdAt: now,
      });
    } else {
      await setMonthlyFee(
        tx,
        ctx,
        {
          contractUnitId: data.contractUnitId,
          fromMonth: line.month,
          monthlyFeeBani: data.amountBani,
          reason: data.reason,
        },
        { now: () => now, periodLock: { isLockedFrom } },
      );
    }
    await recordAudit(tx, ctx, {
      action: "billing.statement.line_amount.change",
      entityType: "statement",
      entityId: data.statementId,
      before: {
        elevatorCode: line.elevatorCode,
        monthlyFeeBani: line.monthlyFeeBani === null ? null : String(line.monthlyFeeBani),
        overrideBani: removed ? String(removed.amountBani) : null,
      },
      after: {
        elevatorCode: line.elevatorCode,
        scope: data.scope,
        amountBani: String(data.amountBani),
      },
      reason: data.reason,
    });
    await regenerate(tx, ctx, line, now);
    return { statementId: data.statementId };
  });
}

/** Drops an amount set by hand: the line goes back to what the engine computes. */
export async function resetLineAmount(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof resetLineAmountSchema>,
  deps: Deps = {},
): Promise<{ statementId: string }> {
  authorize(ctx, MANUAL);
  authorize(ctx, GENERATE);
  const data = resetLineAmountSchema.parse(input);
  const by = actingUser(ctx, MANUAL);
  const now = (deps.now ?? (() => new Date()))();
  return db.transaction(async (tx) => {
    const line = await lockDraftLine(tx, ctx, data);
    const removed = await removeFeeOverride(
      tx,
      { contractUnitId: data.contractUnitId, monthStart: line.periodMonth },
      { by, at: now, reason: data.reason },
    );
    if (!removed) throw new Conflict("already_removed");
    await recordAudit(tx, ctx, {
      action: "billing.statement.line_amount.reset",
      entityType: "statement",
      entityId: data.statementId,
      before: { elevatorCode: line.elevatorCode, overrideBani: String(removed.amountBani) },
      after: null,
      reason: data.reason,
    });
    await regenerate(tx, ctx, line, now);
    return { statementId: data.statementId };
  });
}

interface DraftLine {
  contractId: string;
  /** `actKey` of the statement. */
  act: string;
  /** First day of the statement's month. */
  periodMonth: string;
  /** "YYYY-MM". */
  month: string;
  elevatorCode: string;
  monthlyFeeBani: bigint | null;
  /** The statement covers a quarter, so the amount is the quarter's (ADR-113). */
  quarterly: boolean;
}

/** The unit behind a fee line of an open month's draft, under the exclusive period lock. */
async function lockDraftLine(
  tx: Tx,
  ctx: ActorContext,
  key: { statementId: string; contractUnitId: string },
): Promise<DraftLine> {
  await lockPeriodsExclusive(tx);
  const target = await selectCorrectionTarget(tx, key.statementId);
  if (!target) throw new NotFound();
  if (target.source === "milestone") throw new Conflict("milestone_statement");
  if ((await selectPeriodStatus(tx, target.periodMonth)) === "closed") throw new PeriodLocked();
  if (!target.hasDraft) throw new Conflict("not_draft");
  const month = target.periodMonth.slice(0, 7);
  const contract = await dueContract(tx, ctx, month, target.contractId);
  const unit = contract?.units.find(
    (u) =>
      u.contractUnitId === key.contractUnitId &&
      (target.buildingId === null || u.building.id === target.buildingId),
  );
  if (!unit) throw new Conflict("elevator_not_on_contract");
  return {
    contractId: target.contractId,
    act: actKey(target.contractId, target.buildingId),
    periodMonth: target.periodMonth,
    month,
    elevatorCode: unit.elevatorCode,
    monthlyFeeBani: unit.monthlyFeeBani,
    quarterly: contract!.quarterly,
  };
}

async function regenerate(tx: Tx, ctx: ActorContext, line: DraftLine, now: Date): Promise<void> {
  const { failed } = await generatePeriod(
    tx,
    ctx,
    { month: line.month, contractIds: [line.contractId] },
    { now: () => now, scope: { acts: new Set([line.act]), siblings: false } },
  );
  // Refused by the engine: roll the change back rather than report an amount the draft lacks.
  if (failed.length > 0) throw new Conflict("statement_not_computed");
}
