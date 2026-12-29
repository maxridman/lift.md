import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, NotFound, PeriodLocked } from "@/platform/problem";

import { actKey } from "../act-key";
import { selectCorrectionTarget } from "../db/period";
import {
  insertLines,
  insertVersions,
  lockPeriodsExclusive,
  selectPeriodStatus,
} from "../db/statements";
import { createCorrectionSchema } from "../schemas";
import { computeMonth } from "./compute-month";
import { actingUser, lineValues, versionValues } from "./generate";

const CORRECT = "billing.statement.correct" as const;
const GENERATE = "billing.statement.generate" as const;

/**
 * Starts a correction of an approved statement (ARCHITECTURE 5.6): a new
 * draft version computed from today's inputs, pointing at the live version
 * it corrects, with the reason. The statement keeps its number and its
 * payments (they allocate to the statement, ADR-007); approval of the draft
 * supersedes the old version. A closed month must be reopened first.
 */
export async function createCorrection(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof createCorrectionSchema>,
  deps: { now?: () => Date } = {},
): Promise<{ statementId: string; versionId: string; versionNo: number }> {
  authorize(ctx, CORRECT);
  authorize(ctx, GENERATE);
  const { statementId, reason } = createCorrectionSchema.parse(input);
  const by = actingUser(ctx, CORRECT);
  const now = (deps.now ?? (() => new Date()))();
  return db.transaction(async (tx) => {
    await lockPeriodsExclusive(tx);
    const target = await selectCorrectionTarget(tx, statementId);
    if (!target) throw new NotFound();
    // A milestone statement bills a fixed contract amount (M8, ADR-061): it is
    // not recomputed and takes no extra charges.
    if (target.source === "milestone") throw new Conflict("milestone_statement");
    if ((await selectPeriodStatus(tx, target.periodMonth)) === "closed") throw new PeriodLocked();
    if (!target.liveVersionId) throw new Conflict("not_approved");
    if (target.hasDraft) throw new Conflict("draft_exists");

    const month = target.periodMonth.slice(0, 7);
    const { computed } = await computeMonth(tx, ctx, month, [target.contractId]);
    const key = actKey(target.contractId, target.buildingId);
    const c = computed.find((x) => x.key === key);
    // A contract or address that no longer bills this month (or the engine refuses) can't
    // be corrected by recomputing; the accountant sees why on the statement.
    if (!c) throw new Conflict("contract_not_billed");

    const versionId = newId();
    const versionNo = target.maxVersionNo + 1;
    await insertVersions(tx, [
      {
        id: versionId,
        statementId,
        versionNo,
        status: "draft",
        correctsVersionId: target.liveVersionId,
        correctionReason: reason,
        ...versionValues(c),
        createdBy: by,
        updatedBy: by,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await insertLines(tx, lineValues(versionId, c));
    await recordAudit(tx, ctx, {
      action: "billing.statement.correct",
      entityType: "statement",
      entityId: statementId,
      before: { liveVersionId: target.liveVersionId },
      after: { draftVersionId: versionId, versionNo, totalBani: String(c.result.totalBani) },
      reason,
    });
    return { statementId, versionId, versionNo };
  });
}
