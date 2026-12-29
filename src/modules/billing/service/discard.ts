import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { Conflict, NotFound, PeriodLocked } from "@/platform/problem";

import { actKey } from "../act-key";
import { removeCorrectionOverrides } from "../db/fee-override";
import {
  cancelDraftVersions,
  lockPeriodsExclusive,
  resetEmptyPeriod,
  selectMonthStatements,
  selectPeriodStatus,
  setStatementFlags,
} from "../db/statements";
import { discardDraftsSchema } from "../schemas";
import { computeMonth } from "./compute-month";
import { actingUser } from "./generate";

const GENERATE = "billing.statement.generate" as const;

export interface DiscardResult {
  month: string;
  discarded: number;
  /** No draft or approved statement is left: the month is "not generated" again. */
  emptied: boolean;
}

/**
 * Deletes drafts of an open month (ADR-104): all of them, or the listed
 * statements'. A draft has no number, PDF or debt, so its version is
 * cancelled (kept for the history) and nothing else changes. An approved
 * version is never touched: deleting a correction's draft leaves it in
 * force, drops the amounts set by hand for that correction, and marks it
 * stale only if its inputs still differ. Otherwise manual lines and amounts
 * set by hand are inputs, so they come back when the month is generated again.
 */
export async function discardDrafts(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof discardDraftsSchema>,
  deps: { now?: () => Date } = {},
): Promise<DiscardResult> {
  authorize(ctx, GENERATE);
  const { month, statementIds, reason } = discardDraftsSchema.parse(input);
  const by = actingUser(ctx, GENERATE);
  const now = (deps.now ?? (() => new Date()))();
  const start = `${month}-01`;
  return db.transaction(async (tx) => {
    await lockPeriodsExclusive(tx);
    const status = await selectPeriodStatus(tx, start);
    if (status === undefined) throw new NotFound();
    if (status === "closed") throw new PeriodLocked();
    const wanted = statementIds ? new Set(statementIds) : null;
    const drafts = (await selectMonthStatements(tx, start)).filter(
      (s) => s.draft && (!wanted || wanted.has(s.id)),
    );
    // A listed statement that is no longer a draft: the screen was out of date.
    if (drafts.length === 0 || (wanted && drafts.length !== wanted.size)) {
      throw new Conflict("not_draft");
    }

    await cancelDraftVersions(
      tx,
      drafts.map((s) => s.draft!.id),
      now,
      by,
    );
    await setStatementFlags(
      tx,
      drafts.map((s) => s.id),
      { needsRegeneration: false },
    );
    const corrected = drafts.filter((s) => s.live);
    if (corrected.length > 0) {
      await removeCorrectionOverrides(
        tx,
        corrected.map((s) => s.id),
        { by, at: now, reason },
      );
      const contractIds = [...new Set(corrected.map((s) => s.contractId))];
      const { computed } = await computeMonth(tx, ctx, month, contractIds);
      const hashes = new Map(computed.map((c) => [c.key, c.result.inputsHash]));
      const isStale = (s: (typeof corrected)[number]) =>
        s.live!.inputsHash !== hashes.get(actKey(s.contractId, s.buildingId));
      for (const inputsStale of [true, false]) {
        await setStatementFlags(
          tx,
          corrected.filter((s) => isStale(s) === inputsStale).map((s) => s.id),
          { inputsStale },
        );
      }
    }
    const emptied = await resetEmptyPeriod(tx, start);

    for (const s of drafts) {
      await recordAudit(tx, ctx, {
        action: "billing.statement.discard_draft",
        entityType: "statement",
        entityId: s.id,
        before: { versionId: s.draft!.id, status: "draft" },
        after: { versionId: s.draft!.id, status: "cancelled" },
        reason,
      });
    }
    await recordAudit(tx, ctx, {
      action: "billing.period.discard_drafts",
      entityType: "billing_period",
      entityId: start,
      before: { status },
      after: { status: emptied ? "open" : status, discarded: drafts.length },
      reason,
    });
    return { month, discarded: drafts.length, emptied };
  });
}
