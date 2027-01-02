import { eq, sql } from "drizzle-orm";

import type { Tx } from "@/platform/db/transaction";

import { statement } from "./schema";

/**
 * Data access for splitting an approved act by address (ADR-115). Callers hold
 * the exclusive period key and the statement's row lock.
 */

/** What an approved act carries that a split must keep, or that forbids it. */
export async function selectSplitObstacles(tx: Tx, statementId: string) {
  const { rows } = await tx.execute<{
    issue_date: string;
    total_bani: string;
    paid: boolean;
    deferred: boolean;
    sent: boolean;
  }>(sql`
    SELECT s.issue_date::text AS issue_date, s.total_bani::text AS total_bani,
           s.paid_bani > 0 AS paid,
           EXISTS (SELECT 1 FROM billing.due_deferral d
                    WHERE d.statement_id = s.id AND d.status IN ('requested','approved')) AS deferred,
           -- One invoice per client and month: whatever left draft and "issued" is with the client.
           v.status <> 'approved' OR EXISTS (
             SELECT 1 FROM billing.invoice i
              WHERE i.client_id = s.client_id AND i.period_month = s.period_month AND i.source = 'period'
                AND (i.status IN ('uploaded','exported','signed','delivered','rejected')
                     OR EXISTS (SELECT 1 FROM billing.efactura_submission e
                                 WHERE e.invoice_id = i.id))) AS sent
      FROM billing.statement s JOIN billing.statement_version v ON v.id = s.live_version_id
     WHERE s.id = ${statementId}::uuid`);
  const r = rows[0]!;
  return {
    issueDate: r.issue_date,
    totalBani: BigInt(r.total_bani),
    paid: r.paid,
    deferred: r.deferred,
    sent: r.sent,
  };
}

/** Takes an act out of force: it is no debt any more, and its number stays used. */
export async function withdrawStatement(tx: Tx, statementId: string, by: string, at: Date) {
  await tx
    .update(statement)
    .set({
      liveVersionId: null,
      splitAt: at,
      needsRegeneration: false,
      inputsStale: false,
      updatedBy: by,
      updatedAt: at,
    })
    .where(eq(statement.id, statementId));
}
