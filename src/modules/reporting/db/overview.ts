import { sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";
import type { ReceivableDepartment, ReceivableRow } from "../engine/aging";

/**
 * Reads for the management overview (ADR-060). The only place outside the
 * owning modules that reads their published `v_public_*` views, and the only
 * reader of the `reporting.mv_*` views (`pnpm sql:check` enforces both).
 * Problems read the plain views (live); everything else the materialized
 * views (as of the last refresh). Dates come back as ISO strings and money
 * as bigint.
 */
type Day = string;
const big = (v: string | null | undefined): bigint => BigInt(v ?? "0");

/* ---- Open problems (live) ---- */

export async function countEfacturaProblems(db: DbExecutor): Promise<number> {
  const res = await db.execute<{ n: number }>(
    sql`SELECT coalesce(sum(n), 0)::int AS n FROM billing.v_public_efactura_problem`,
  );
  return res.rows[0]!.n;
}

export async function countStaleStatements(db: DbExecutor): Promise<number> {
  const res = await db.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM billing.v_public_statement_state
     WHERE inputs_stale OR needs_regeneration`);
  return res.rows[0]!.n;
}

/** Milestones due (their signing, stage or date has come) and not billed yet. */
export async function countDueMilestones(db: DbExecutor, today: Day): Promise<number> {
  const res = await db.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM sales.v_public_milestone
     WHERE contract_status <> 'cancelled' AND statement_id IS NULL
       AND (due_at IS NOT NULL OR (due_kind = 'date' AND due_on <= ${today}::date))`);
  return res.rows[0]!.n;
}

/** Bank payments nobody has placed yet, and the money that came in with them. */
export async function selectBankToReview(
  db: DbExecutor,
): Promise<{ n: number; incomingBani: bigint }> {
  const res = await db.execute<{ n: number; incoming: string }>(sql`
    SELECT count(*)::int AS n,
           coalesce(sum(amount_bani) FILTER (WHERE direction = 'credit'), 0)::text AS incoming
      FROM bank.v_public_transaction
     WHERE status IN ('unmatched', 'suggested')`);
  const r = res.rows[0]!;
  return { n: r.n, incomingBani: big(r.incoming) };
}

export async function countServicingOpenItems(
  db: DbExecutor,
): Promise<{ idleReported: number; partsRequested: number }> {
  const res = await db.execute<{ kind: string; n: number }>(
    sql`SELECT kind, n FROM servicing.v_public_open_item`,
  );
  const of = (kind: string) => res.rows.find((r) => r.kind === kind)?.n ?? 0;
  return { idleReported: of("idle_reported"), partsRequested: of("part_requested") };
}

/** Supplier orders placed and not fully received, past their expected day. */
export async function countLateOrders(db: DbExecutor, today: Day): Promise<number> {
  const res = await db.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM procurement.v_public_request
     WHERE status IN ('ordered', 'partially_received') AND expected_on < ${today}::date`);
  return res.rows[0]!.n;
}

export async function countOverdueTasks(db: DbExecutor, today: Day): Promise<number> {
  const res = await db.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM projects.v_public_open_task WHERE due_on < ${today}::date`);
  return res.rows[0]!.n;
}

export async function countPendingOffers(db: DbExecutor): Promise<number> {
  const res = await db.execute<{ n: number }>(
    sql`SELECT coalesce(sum(n), 0)::int AS n FROM sales.v_public_offer_pending`,
  );
  return res.rows[0]!.n;
}

/* ---- Money and trends (as of the last refresh) ---- */

export async function selectReceivables(db: DbExecutor): Promise<ReceivableRow[]> {
  const res = await db.execute<{
    client_id: string;
    due_date: string;
    outstanding: string;
    department: ReceivableDepartment;
  }>(sql`
    SELECT client_id, due_date::text AS due_date, outstanding_bani::text AS outstanding, department
      FROM reporting.mv_receivable_by_client_due WHERE outstanding_bani > 0`);
  return res.rows.map((r) => ({
    clientId: r.client_id,
    dueDate: r.due_date,
    outstandingBani: big(r.outstanding),
    department: r.department,
  }));
}

export async function selectClientCredits(
  db: DbExecutor,
): Promise<{ clientId: string; creditBani: bigint }[]> {
  const res = await db.execute<{ client_id: string; credit: string }>(sql`
    SELECT client_id, credit_bani::text AS credit FROM reporting.mv_client_credit
     ORDER BY credit_bani DESC, client_id`);
  return res.rows.map((r) => ({ clientId: r.client_id, creditBani: big(r.credit) }));
}

/** Client names for the few rows the overview lists (published register view). */
export async function selectClientNames(
  db: DbExecutor,
  ids: readonly string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const res = await db.execute<{ id: string; name: string }>(sql`
    SELECT id, name FROM register.v_public_client
     WHERE id IN (${sql.join(
       ids.map((id) => sql`${id}::uuid`),
       sql`, `,
     )})`);
  return new Map(res.rows.map((r) => [r.id, r.name]));
}

export async function selectOpenSupplierOrders(
  db: DbExecutor,
  today: Day,
): Promise<{ supplierId: string | null; supplierName: string | null; n: number; late: number }[]> {
  const res = await db.execute<{
    supplier_id: string | null;
    supplier_name: string | null;
    n: number;
    late: number;
  }>(sql`
    SELECT supplier_id, supplier_name, count(*)::int AS n,
           count(*) FILTER (WHERE expected_on < ${today}::date)::int AS late
      FROM reporting.mv_open_supplier_order
     GROUP BY supplier_id, supplier_name
     ORDER BY n DESC, supplier_name`);
  return res.rows.map((r) => ({
    supplierId: r.supplier_id,
    supplierName: r.supplier_name,
    n: r.n,
    late: r.late,
  }));
}

/** Outgoing payments per month and category key, from `fromMonth` on. */
export async function selectDebits(
  db: DbExecutor,
  fromMonth: Day,
): Promise<{ month: Day; categoryKey: string; amountBani: bigint }[]> {
  const res = await db.execute<{ month: string; category_key: string; amount: string }>(sql`
    SELECT month::text AS month, category_key, amount_bani::text AS amount
      FROM reporting.mv_bank_month_category
     WHERE direction = 'debit' AND month >= ${fromMonth}::date`);
  return res.rows.map((r) => ({
    month: r.month,
    categoryKey: r.category_key,
    amountBani: big(r.amount),
  }));
}

/** Confirmed stops that began by `day` and had not ended on it. */
export async function countIdleOn(db: DbExecutor, day: Day): Promise<number> {
  const res = await db.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM servicing.v_public_idle_period
     WHERE status = 'confirmed' AND from_day <= ${day}::date
       AND (until_day IS NULL OR until_day > ${day}::date)`);
  return res.rows[0]!.n;
}

/**
 * Confirmed stops that have begun and not ended: count, fee-affecting, days so
 * far, and how many have lasted longer than `longDays`.
 */
export async function selectOpenIdle(
  db: DbExecutor,
  today: Day,
  longDays: number,
): Promise<{ open: number; affectingFee: number; daysStopped: number; long: number }> {
  const res = await db.execute<{
    open: number;
    affecting: number;
    days: number;
    long: number;
  }>(sql`
    SELECT count(*)::int AS open,
           count(*) FILTER (WHERE affects_fee)::int AS affecting,
           coalesce(sum(${today}::date + 1 - from_day), 0)::int AS days,
           count(*) FILTER (WHERE ${today}::date + 1 - from_day > ${longDays}::int)::int AS long
      FROM servicing.v_public_idle_period
     WHERE status = 'confirmed' AND from_day <= ${today}::date
       AND (until_day IS NULL OR until_day > ${today}::date)`);
  const r = res.rows[0]!;
  return { open: r.open, affectingFee: r.affecting, daysStopped: r.days, long: r.long };
}

export async function selectIdleByMonth(
  db: DbExecutor,
): Promise<{ month: Day; idleDays: number; elevators: number }[]> {
  const res = await db.execute<{ month: string; idle_days: number; elevators: number }>(sql`
    SELECT month::text AS month, idle_days, elevators FROM reporting.mv_idle_by_month
     ORDER BY month`);
  return res.rows.map((r) => ({ month: r.month, idleDays: r.idle_days, elevators: r.elevators }));
}

export async function selectProjectStages(
  db: DbExecutor,
): Promise<{ stage: string; status: string; n: number }[]> {
  const res = await db.execute<{ stage: string; status: string; n: number }>(sql`
    SELECT stage, status, n FROM reporting.mv_project_stage ORDER BY stage, status`);
  return res.rows;
}

export interface BillingMonthRow {
  month: Day;
  statements: number;
  draft: number;
  approved: number;
  uploaded: number;
  signed: number;
  other: number;
  stale: number;
  billedBani: bigint;
  collectedBani: bigint;
}

export async function selectBillingMonths(db: DbExecutor): Promise<BillingMonthRow[]> {
  const res = await db.execute<{
    period_month: string;
    statements: number;
    draft_n: number;
    approved_n: number;
    uploaded_n: number;
    signed_n: number;
    other_n: number;
    stale_n: number;
    billed: string;
    collected: string;
  }>(sql`
    SELECT period_month::text AS period_month, statements, draft_n, approved_n, uploaded_n,
           signed_n, other_n, stale_n, billed_bani::text AS billed, collected_bani::text AS collected
      FROM reporting.mv_billing_month ORDER BY period_month`);
  return res.rows.map((r) => ({
    month: r.period_month,
    statements: r.statements,
    draft: r.draft_n,
    approved: r.approved_n,
    uploaded: r.uploaded_n,
    signed: r.signed_n,
    other: r.other_n,
    stale: r.stale_n,
    billedBani: big(r.billed),
    collectedBani: big(r.collected),
  }));
}

/** The latest closed billing month and the status of `month`, if it exists. */
export async function selectPeriods(
  db: DbExecutor,
  month: Day,
): Promise<{ lastClosed: Day | null; currentStatus: string | null }> {
  const res = await db.execute<{ last_closed: string | null; current_status: string | null }>(sql`
    SELECT (SELECT max(month)::text FROM billing.v_public_period WHERE status = 'closed') AS last_closed,
           (SELECT status FROM billing.v_public_period WHERE month = ${month}::date) AS current_status`);
  const r = res.rows[0]!;
  return { lastClosed: r.last_closed, currentStatus: r.current_status };
}

/** The first VAT rule that starts after today (OQ-08 default: shown, not tracked). */
export async function selectNextVatChange(
  db: DbExecutor,
  today: Day,
): Promise<{
  validFrom: Day;
  buildingType: string;
  lineKind: string;
  treatment: string;
  rateBp: number;
} | null> {
  const res = await db.execute<{
    valid_from: string;
    building_type: string;
    line_kind: string;
    treatment: string;
    rate_bp: number;
  }>(sql`
    SELECT valid_from::text AS valid_from, building_type, line_kind, treatment, rate_bp
      FROM billing.v_public_vat_rule
     WHERE valid_from > ${today}::date
     ORDER BY valid_from, building_type, line_kind LIMIT 1`);
  const r = res.rows[0];
  return r
    ? {
        validFrom: r.valid_from,
        buildingType: r.building_type,
        lineKind: r.line_kind,
        treatment: r.treatment,
        rateBp: r.rate_bp,
      }
    : null;
}

export async function selectLeadsBySource(
  db: DbExecutor,
  fromDay: Day,
): Promise<{ source: string | null; n: number }[]> {
  const res = await db.execute<{ source: string | null; n: number }>(sql`
    SELECT source, sum(n)::int AS n FROM reporting.mv_sales_leads_by_day
     WHERE day >= ${fromDay}::date GROUP BY source ORDER BY n DESC, source`);
  return res.rows;
}

export async function selectPipeline(
  db: DbExecutor,
): Promise<{ stage: string; n: number; estimatedBani: bigint }[]> {
  const res = await db.execute<{ stage: string; n: number; estimated: string }>(sql`
    SELECT stage, n, estimated_bani::text AS estimated FROM reporting.mv_sales_pipeline`);
  return res.rows.map((r) => ({ stage: r.stage, n: r.n, estimatedBani: big(r.estimated) }));
}

export async function selectFees(
  db: DbExecutor,
): Promise<{ contractId: string; fromDay: Day; untilDay: Day | null; monthlyFeeBani: bigint }[]> {
  const res = await db.execute<{
    contract_id: string;
    from_day: string;
    until_day: string | null;
    fee: string;
  }>(sql`
    SELECT contract_id, from_day::text AS from_day, until_day::text AS until_day, monthly_fee_bani::text AS fee
      FROM reporting.mv_fee_version`);
  return res.rows.map((r) => ({
    contractId: r.contract_id,
    fromDay: r.from_day,
    untilDay: r.until_day,
    monthlyFeeBani: big(r.fee),
  }));
}

/** Contracts with one statement per quarter and since when (a handful of rows, read live). */
export async function selectQuarterly(
  db: DbExecutor,
): Promise<{ contractId: string; fromDay: Day; untilDay: Day | null }[]> {
  const res = await db.execute<{ contract_id: string; from_day: string; until_day: string | null }>(
    sql`SELECT contract_id, from_day::text AS from_day, until_day::text AS until_day
          FROM register.v_public_quarterly`,
  );
  return res.rows.map((r) => ({
    contractId: r.contract_id,
    fromDay: r.from_day,
    untilDay: r.until_day,
  }));
}

export async function selectOpenMilestones(db: DbExecutor): Promise<
  {
    amountBani: bigint;
    dueKind: "signing" | "stage" | "date";
    dueOn: Day | null;
    dueReachedOn: Day | null;
  }[]
> {
  const res = await db.execute<{
    amount: string;
    due_kind: "signing" | "stage" | "date";
    due_on: string | null;
    due_reached_on: string | null;
  }>(sql`
    SELECT amount_bani::text AS amount, due_kind, due_on::text AS due_on,
           (due_at AT TIME ZONE 'Europe/Chisinau')::date::text AS due_reached_on
      FROM reporting.mv_milestone`);
  return res.rows.map((r) => ({
    amountBani: big(r.amount),
    dueKind: r.due_kind,
    dueOn: r.due_on,
    dueReachedOn: r.due_reached_on,
  }));
}
