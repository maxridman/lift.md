import type { z } from "zod";

import { lastActionAt, recordAudit } from "@/modules/audit";
import { type ActorContext, authorize } from "@/platform/actor";
import type { Db, Tx } from "@/platform/db/transaction";
import { Conflict, NotFound, PeriodLocked } from "@/platform/problem";

import { actKey } from "../act-key";
import { selectClientInvoices, supersedeVersion } from "../db/approval";
import { setInvoiceStatus } from "../db/efactura";
import { selectCorrectionTarget } from "../db/period";
import { selectSplitObstacles, withdrawStatement } from "../db/split";
import {
  lockPeriodsExclusive,
  type MonthStatementRow,
  selectMonthStatements,
  selectPeriodStatus,
  selectWholeActs,
} from "../db/statements";
import { splitStatementSchema } from "../schemas";
import { approveStatements } from "./approve";
import { computeMonth } from "./compute-month";
import { actingUser, generatePeriod } from "./generate";

const CORRECT = "billing.statement.correct" as const;
const APPROVE = "billing.statement.approve" as const;
const GENERATE = "billing.statement.generate" as const;

export interface SplitResult {
  month: string;
  /** The acts that replace it, one per address, already approved. */
  acts: { statementId: string; number: string }[];
}

/**
 * Splits an approved act that covers several addresses, from before acts were
 * made per address (ADR-115, amended 2027-01-02), into one approved act per
 * address. The old act leaves the debts and keeps its number, which is never
 * used again; its version stays as superseded. The client's invoice is rebuilt
 * over the new acts and totals the same; one issued but not sent is withdrawn.
 *
 * All or nothing, and only while nobody relies on the old act: the month is
 * open, no money or deferral is on it, and its invoice has not been sent. Its
 * inputs must be unchanged, so a split never changes what the client owes.
 */
export async function splitStatement(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof splitStatementSchema>,
  deps: { now?: () => Date } = {},
): Promise<SplitResult> {
  authorize(ctx, CORRECT);
  authorize(ctx, APPROVE);
  authorize(ctx, GENERATE);
  const { statementId, reason } = splitStatementSchema.parse(input);
  const by = actingUser(ctx, CORRECT);
  const now = (deps.now ?? (() => new Date()))();
  return db.transaction(async (tx) => {
    await lockPeriodsExclusive(tx);
    const target = await selectCorrectionTarget(tx, statementId);
    if (!target) throw new NotFound();
    if (target.source === "milestone") throw new Conflict("milestone_statement");
    if (target.buildingId !== null) throw new Conflict("act_split_single");
    if ((await selectPeriodStatus(tx, target.periodMonth)) === "closed") throw new PeriodLocked();
    if (!target.liveVersionId) throw new Conflict("not_approved");
    if (target.hasDraft) throw new Conflict("draft_exists");

    // Locked before the check: an upload being queued right now is waited for, then seen.
    const invoices = await selectClientInvoices(tx, target.clientId, target.periodMonth);
    const act = await selectSplitObstacles(tx, statementId);
    if (act.paid) throw new Conflict("act_split_paid");
    if (act.deferred) throw new Conflict("act_split_deferred");
    if (act.sent || (await everExported(tx, invoices))) throw new Conflict("act_split_sent");

    const month = target.periodMonth.slice(0, 7);
    const { contractId } = target;
    await assertInputsUnchanged(tx, ctx, month, contractId);

    await supersedeVersion(tx, target.liveVersionId, by, now);
    // An invoice issued but not sent names the old act: it must not leave any more.
    const withdrawn = invoices.filter((i) => i.status === "approved").map((i) => i.id);
    for (const id of withdrawn) {
      await setInvoiceStatus(tx, id, ["approved"], "superseded", by, now);
    }
    await withdrawStatement(tx, statementId, by, now);
    // Edits that came back and were never settled would keep the contract whole.
    if ((await selectWholeActs(tx, target.periodMonth, [contractId])).size > 0) {
      throw new Conflict("act_split_edits");
    }

    const clock = { now: () => now };
    const scope = {
      acts: new Set<string>(),
      siblings: false,
      splitContracts: new Set([contractId]),
    };
    await generatePeriod(tx, ctx, { month, contractIds: [contractId] }, { ...clock, scope });
    const drafts = (await monthActs(tx, target.periodMonth, contractId)).filter((s) => s.draft);
    const { approved, refused } = await approveStatements(
      tx,
      ctx,
      { month, statementIds: drafts.map((s) => s.id), issueDate: act.issueDate },
      clock,
    );
    if (refused.length > 0 || approved.length === 0) throw new Conflict("act_split_refused");
    // One address: the act would only change its number.
    if (approved.length === 1) throw new Conflict("act_split_single");
    const totals = await Promise.all(approved.map((a) => selectSplitObstacles(tx, a.statementId)));
    // Same inputs, same lines: a difference would be a bug, and is never saved.
    if (totals.reduce((sum, a) => sum + a.totalBani, 0n) !== act.totalBani) {
      throw new Error(`splitting statement ${statementId} changed its total`);
    }

    const acts = approved.map(({ statementId: id, number }) => ({ statementId: id, number }));
    await recordAudit(tx, ctx, {
      action: "billing.statement.split",
      entityType: "statement",
      entityId: statementId,
      before: { liveVersionId: target.liveVersionId, number: target.number },
      after: { liveVersionId: null, acts, withdrawnInvoices: withdrawn },
      reason,
    });
    return { month, acts };
  });
}

const monthActs = (tx: Tx, monthStart: string, contractId: string): Promise<MonthStatementRow[]> =>
  selectMonthStatements(tx, monthStart, [contractId]);

/**
 * An invoice sent by hand and then replaced is only "superseded" now, like one
 * that never left: the audit row of its export tells them apart.
 */
async function everExported(tx: Tx, invoices: readonly { id: string }[]): Promise<boolean> {
  for (const { id } of invoices) {
    const entry = { action: "billing.invoice.mark_exported", entityType: "invoice", entityId: id };
    if (await lastActionAt(tx, entry)) return true;
  }
  return false;
}

/** What the act bills is what the contract bills today; else it is corrected first. */
async function assertInputsUnchanged(
  tx: Tx,
  ctx: ActorContext,
  month: string,
  contractId: string,
): Promise<void> {
  const whole = actKey(contractId, null);
  const { computed } = await computeMonth(tx, ctx, month, [contractId]);
  const act = (await monthActs(tx, `${month}-01`, contractId)).find((s) => s.buildingId === null);
  const today = computed.find((c) => c.key === whole);
  if (!today || today.result.inputsHash !== act?.live?.inputsHash) {
    throw new Conflict("act_split_changed");
  }
}
