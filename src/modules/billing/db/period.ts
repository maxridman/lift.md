import { and, eq, ne, sql } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import { actKey } from "../act-key";
import type { CloseBlockers } from "../close-blockers";
import { billingPeriod } from "./schema";

/**
 * Data access for closing and reopening a month and for corrections (M2
 * phase 9, ADR-025). Callers hold the exclusive period key.
 */

/** Statuses a document may have when its month closes (ARCHITECTURE 5.6 step 6). */
export const CLOSABLE_STATUSES = ["uploaded", "exported", "signed", "delivered"] as const;

/** The month's acts that were not cancelled, as `actKey`s. */
export async function selectBilledActs(db: DbExecutor, month: string): Promise<Set<string>> {
  const { rows } = await db.execute<{ contract_id: string; building_id: string | null }>(sql`
    SELECT DISTINCT s.contract_id, s.building_id FROM billing.statement s
      JOIN billing.statement_version v ON v.statement_id = s.id
     WHERE s.period_month = ${month}::date AND s.source = 'period'
       AND v.status NOT IN ('superseded','cancelled')`);
  return new Set(rows.map((r) => actKey(r.contract_id, r.building_id)));
}

export async function selectCloseBlockers(
  db: DbExecutor,
  month: string,
): Promise<Omit<CloseBlockers, "notBilled" | "undecided">> {
  const sent = sql.raw(CLOSABLE_STATUSES.map((s) => `'${s}'`).join(","));
  const { rows } = await db.execute<{
    drafts: number;
    flagged: number;
    not_sent: number;
    draft_invoices: number;
    invoices_not_sent: number;
    open_edits: number;
  }>(sql`
    SELECT
      (SELECT count(*)::int FROM billing.statement_version v
         JOIN billing.statement s ON s.id = v.statement_id
        WHERE s.period_month = ${month}::date AND v.status = 'draft') AS drafts,
      (SELECT count(*)::int FROM billing.statement s
        WHERE s.period_month = ${month}::date AND (s.needs_regeneration OR s.inputs_stale)) AS flagged,
      (SELECT count(*)::int FROM billing.statement s
        WHERE s.period_month = ${month}::date
          AND (EXISTS (SELECT 1 FROM billing.statement_version v
                        WHERE v.id = s.live_version_id AND v.status NOT IN (${sent}))
               -- e-Factura rejected the latest version: it must be corrected first.
               OR (SELECT v.status FROM billing.statement_version v
                    WHERE v.statement_id = s.id AND v.status <> 'cancelled'
                    ORDER BY v.version_no DESC LIMIT 1) = 'rejected')
      ) AS not_sent,
      (SELECT count(*)::int FROM billing.invoice i
        WHERE i.period_month = ${month}::date AND i.status = 'draft') AS draft_invoices,
      (SELECT count(*)::int FROM billing.invoice i
        WHERE i.period_month = ${month}::date
          AND i.status IN ('approved','rejected')) AS invoices_not_sent,
      (SELECT count(*)::int FROM billing.act_edit_set e
         JOIN billing.statement s ON s.id = e.statement_id
        WHERE s.period_month = ${month}::date AND e.status IN ('draft','sent')) AS open_edits`);
  const r = rows[0]!;
  return {
    drafts: r.drafts,
    flagged: r.flagged,
    notSent: r.not_sent,
    draftInvoices: r.draft_invoices,
    invoicesNotSent: r.invoices_not_sent,
    openEdits: r.open_edits,
  };
}

/**
 * Months from `from` on in which the contract has a statement that left draft
 * (rejected by e-Factura counts: it was numbered), or active lines or amounts
 * entered by hand. "YYYY-MM", oldest first.
 */
export async function selectContractActs(
  db: DbExecutor,
  contractId: string,
  from: string,
  /** Only acts that bill this address; else all of the contract's. */
  buildingId?: string,
): Promise<{ approved: string[]; byHand: string[] }> {
  const { rows } = await db.execute<{ kind: "approved" | "by_hand"; month: string }>(sql`
    SELECT DISTINCT kind, to_char(period_month, 'YYYY-MM') AS month FROM (
      SELECT 'approved' AS kind, s.period_month FROM billing.statement s
        JOIN billing.statement_version v ON v.statement_id = s.id
       WHERE s.contract_id = ${contractId}::uuid AND s.source = 'period'
         AND s.period_month >= ${from}::date
         AND v.status NOT IN ('draft','superseded','cancelled')
         ${buildingId ? sql`AND (s.building_id IS NULL OR s.building_id = ${buildingId}::uuid)` : sql``}
      UNION ALL
      SELECT 'by_hand', period_month FROM billing.manual_charge
       WHERE contract_id = ${contractId}::uuid AND removed_at IS NULL
         AND period_month >= ${from}::date
      UNION ALL
      SELECT 'by_hand', period_month FROM billing.fee_override
       WHERE contract_id = ${contractId}::uuid AND removed_at IS NULL
         AND period_month >= ${from}::date) m
     ORDER BY 2`);
  const months = (kind: string) => rows.filter((r) => r.kind === kind).map((r) => r.month);
  return { approved: months("approved"), byHand: months("by_hand") };
}

export async function closePeriodRow(db: DbExecutor, month: string, by: string, at: Date) {
  const rows = await db
    .update(billingPeriod)
    .set({ status: "closed", closedAt: at, closedBy: by })
    .where(and(eq(billingPeriod.month, month), ne(billingPeriod.status, "closed")))
    .returning({ month: billingPeriod.month });
  if (rows.length !== 1) throw new Error(`period ${month} was not open to close`);
}

export async function reopenPeriodRow(db: DbExecutor, month: string) {
  const rows = await db
    .update(billingPeriod)
    .set({
      status: "review",
      closedAt: null,
      closedBy: null,
      reopenCount: sql`${billingPeriod.reopenCount} + 1`,
    })
    .where(and(eq(billingPeriod.month, month), eq(billingPeriod.status, "closed")))
    .returning({ month: billingPeriod.month });
  if (rows.length !== 1) throw new Error(`period ${month} was not closed`);
}

export interface CorrectionTarget {
  statementId: string;
  contractId: string;
  clientId: string;
  /** It was split by address (ADR-115): nothing can be changed on it any more. */
  split: boolean;
  /** Null: a milestone, or an act for the whole contract (ADR-115). */
  buildingId: string | null;
  periodMonth: string;
  number: string | null;
  liveVersionId: string | null;
  hasDraft: boolean;
  maxVersionNo: number;
  /** 'period' (servicing month) or 'milestone' (M8, fixed amount; not recomputed). */
  source: "period" | "milestone";
}

/** The statement to correct, locked (lock order: period key, then statement). */
export async function selectCorrectionTarget(
  tx: Tx,
  statementId: string,
): Promise<CorrectionTarget | undefined> {
  const { rows } = await tx.execute<{
    id: string;
    contract_id: string;
    client_id: string;
    split: boolean;
    building_id: string | null;
    period_month: string;
    number: string | null;
    live_version_id: string | null;
    has_draft: boolean;
    max_version_no: number | null;
    source: "period" | "milestone";
  }>(sql`
    SELECT s.id, s.contract_id, s.client_id, s.split_at IS NOT NULL AS split, s.building_id, s.source, to_char(s.period_month, 'YYYY-MM-DD') AS period_month, s.number,
           s.live_version_id,
           EXISTS (SELECT 1 FROM billing.statement_version v
                    WHERE v.statement_id = s.id AND v.status = 'draft') AS has_draft,
           (SELECT max(v.version_no) FROM billing.statement_version v
             WHERE v.statement_id = s.id) AS max_version_no
      FROM billing.statement s
     WHERE s.id = ${statementId}::uuid
       FOR NO KEY UPDATE OF s`);
  const r = rows[0];
  if (!r) return undefined;
  return {
    statementId: r.id,
    contractId: r.contract_id,
    clientId: r.client_id,
    split: r.split,
    buildingId: r.building_id,
    periodMonth: r.period_month,
    number: r.number,
    liveVersionId: r.live_version_id,
    hasDraft: r.has_draft,
    maxVersionNo: Number(r.max_version_no ?? 0),
    source: r.source,
  };
}
