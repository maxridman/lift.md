import { and, eq, isNull, sql } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import { payment, paymentAllocation } from "./schema";
import { coversQuarter } from "./statements";

/**
 * Data access for payments and allocations (M2 phase 11, ADR-055). Lock
 * order for every writer: statements (id order), then the payment.
 */

const idList = (ids: readonly string[]) =>
  sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );

export async function insertPayment(db: DbExecutor, row: typeof payment.$inferInsert) {
  await db.insert(payment).values(row);
}

export interface PaymentRow {
  id: string;
  clientId: string | null;
  receivedOn: string;
  amountBani: bigint;
  method: string;
  reference: string | null;
  voidedAt: Date | null;
  voidReason: string | null;
  bankTransactionId: string | null;
  /** What the payment is against (CRM revision 1, remark 10). */
  receivableTypeId: string | null;
  allocatedBani: bigint;
  createdAt: Date;
}

const paymentColumns = sql`p.id, p.client_id, p.received_on::text AS received_on, p.amount_bani::text AS amount_bani,
  p.method, p.reference, p.voided_at, p.void_reason, p.bank_transaction_id, p.receivable_type_id, p.created_at,
  (SELECT coalesce(sum(a.amount_bani), 0) FROM billing.payment_allocation a
    WHERE a.payment_id = p.id AND a.reversed_at IS NULL)::text AS allocated_bani`;

type RawPayment = {
  id: string;
  client_id: string | null;
  received_on: string;
  amount_bani: string;
  method: string;
  reference: string | null;
  voided_at: Date | string | null;
  void_reason: string | null;
  bank_transaction_id: string | null;
  receivable_type_id: string | null;
  created_at: Date | string;
  allocated_bani: string;
};

const toPayment = (r: RawPayment): PaymentRow => ({
  id: r.id,
  clientId: r.client_id,
  receivedOn: r.received_on,
  amountBani: BigInt(r.amount_bani),
  method: r.method,
  reference: r.reference,
  voidedAt: r.voided_at ? new Date(r.voided_at) : null,
  voidReason: r.void_reason,
  bankTransactionId: r.bank_transaction_id,
  receivableTypeId: r.receivable_type_id,
  allocatedBani: BigInt(r.allocated_bani),
  createdAt: new Date(r.created_at),
});

/**
 * The payment. With `lock` it is first locked in a statement of its own, so
 * the read that follows sees allocations committed while it waited (ADR-055:
 * writers lock the payment before its statements).
 */
export async function selectPayment(
  db: DbExecutor,
  id: string,
  lock = false,
): Promise<PaymentRow | undefined> {
  if (lock) await db.execute(sql`SELECT 1 FROM billing.payment WHERE id = ${id} FOR UPDATE`);
  const res = await db.execute<RawPayment>(
    sql`SELECT ${paymentColumns} FROM billing.payment p WHERE p.id = ${id}`,
  );
  return res.rows[0] ? toPayment(res.rows[0]) : undefined;
}

export async function selectPayments(
  db: DbExecutor,
  f: { clientId?: string; from?: string; to?: string; limit: number },
): Promise<PaymentRow[]> {
  const res = await db.execute<RawPayment>(sql`
    SELECT ${paymentColumns} FROM billing.payment p
     WHERE true
       ${f.clientId ? sql`AND p.client_id = ${f.clientId}` : sql``}
       ${f.from ? sql`AND p.received_on >= ${f.from}::date` : sql``}
       ${f.to ? sql`AND p.received_on <= ${f.to}::date` : sql``}
     ORDER BY p.received_on DESC, p.id DESC
     LIMIT ${f.limit}`);
  return res.rows.map(toPayment);
}

/** `period`: a monthly servicing statement; `milestone`: a sales milestone (ADR-061). */
export type StatementSource = "period" | "milestone";

export interface OpenStatement {
  id: string;
  number: string | null;
  periodMonth: string;
  dueDate: string | null;
  totalBani: bigint;
  paidBani: bigint;
}

/**
 * A client's approved statements with something left to pay, oldest due
 * first; `lock` takes them FOR UPDATE in id order, after the payment
 * (corrections lock one statement at a time and never a payment).
 */
export async function selectOpenStatements(
  tx: DbExecutor,
  clientId: string,
  opts: { ids?: readonly string[]; lock?: boolean; source?: StatementSource } = {},
): Promise<OpenStatement[]> {
  const source = opts.source ? sql`AND s.source = ${opts.source}` : sql``;
  if (opts.lock) {
    await tx.execute(sql`
      SELECT s.id FROM billing.statement s
       WHERE s.client_id = ${clientId} AND s.live_version_id IS NOT NULL
         ${opts.ids ? sql`AND s.id IN (${idList(opts.ids)})` : sql`AND s.payment_status <> 'paid'`}
         ${source}
       ORDER BY s.id FOR UPDATE`);
  }
  const res = await tx.execute<{
    id: string;
    number: string | null;
    period_month: string;
    due_date: string | null;
    total_bani: string;
    paid_bani: string;
  }>(sql`
    SELECT s.id, s.number, s.period_month::text AS period_month, s.due_date::text AS due_date,
           s.total_bani::text AS total_bani, s.paid_bani::text AS paid_bani
      FROM billing.statement s
     WHERE s.client_id = ${clientId} AND s.live_version_id IS NOT NULL
       ${opts.ids ? sql`AND s.id IN (${idList(opts.ids)})` : sql`AND s.payment_status <> 'paid'`}
       ${source}
     ORDER BY s.due_date NULLS LAST, s.period_month, s.number`);
  return res.rows.map((r) => ({
    id: r.id,
    number: r.number,
    periodMonth: r.period_month,
    dueDate: r.due_date,
    totalBani: BigInt(r.total_bani),
    paidBani: BigInt(r.paid_bani),
  }));
}

export async function selectStatementClient(
  db: DbExecutor,
  statementIds: readonly string[],
): Promise<Map<string, string>> {
  if (statementIds.length === 0) return new Map();
  const res = await db.execute<{ id: string; client_id: string }>(sql`
    SELECT id, client_id FROM billing.statement
     WHERE id IN (${idList(statementIds)})`);
  return new Map(res.rows.map((r) => [r.id, r.client_id]));
}

export async function insertAllocations(
  tx: Tx,
  rows: (typeof paymentAllocation.$inferInsert)[],
): Promise<void> {
  if (rows.length > 0) await tx.insert(paymentAllocation).values(rows);
}

export interface AllocationRow {
  id: string;
  paymentId: string;
  /** Exactly one of the two is set (payment_allocation_target_ck). */
  statementId: string | null;
  receivableId: string | null;
  clientId: string;
  amountBani: bigint;
  reversedAt: Date | null;
  createdAt: Date;
}

export async function selectAllocation(tx: Tx, id: string): Promise<AllocationRow | undefined> {
  const [row] = await tx
    .select({
      id: paymentAllocation.id,
      paymentId: paymentAllocation.paymentId,
      statementId: paymentAllocation.statementId,
      receivableId: paymentAllocation.receivableId,
      clientId: paymentAllocation.clientId,
      amountBani: paymentAllocation.amountBani,
      reversedAt: paymentAllocation.reversedAt,
      createdAt: paymentAllocation.createdAt,
    })
    .from(paymentAllocation)
    .where(eq(paymentAllocation.id, id));
  return row;
}

/**
 * All allocations of a payment for display: statement number and month, or
 * the description of a receivable added by hand.
 */
export async function selectPaymentAllocations(db: DbExecutor, paymentId: string) {
  const res = await db.execute<{
    id: string;
    statement_id: string | null;
    receivable_id: string | null;
    description: string | null;
    number: string | null;
    period_month: string | null;
    quarterly: boolean | null;
    amount_bani: string;
    created_at: Date | string;
    reversed_at: Date | string | null;
  }>(sql`
    SELECT a.id, a.statement_id, a.receivable_id, r.description, s.number,
           s.period_month::text AS period_month, ${coversQuarter("v")} AS quarterly,
           a.amount_bani::text AS amount_bani, a.created_at, a.reversed_at
      FROM billing.payment_allocation a
      LEFT JOIN billing.statement s ON s.id = a.statement_id
      LEFT JOIN billing.statement_version v ON v.id = s.live_version_id
      LEFT JOIN billing.manual_receivable r ON r.id = a.receivable_id
     WHERE a.payment_id = ${paymentId}
     ORDER BY a.created_at, a.id`);
  return res.rows.map((r) => ({
    id: r.id,
    statementId: r.statement_id,
    receivableId: r.receivable_id,
    description: r.description,
    number: r.number,
    periodMonth: r.period_month,
    quarterly: r.quarterly === true,
    amountBani: BigInt(r.amount_bani),
    createdAt: new Date(r.created_at),
    reversedAt: r.reversed_at ? new Date(r.reversed_at) : null,
  }));
}

export async function reverseAllocations(
  tx: Tx,
  where: { id?: string; paymentId?: string },
  by: string,
  at: Date,
): Promise<number> {
  const conds = [isNull(paymentAllocation.reversedAt)];
  if (where.id) conds.push(eq(paymentAllocation.id, where.id));
  if (where.paymentId) conds.push(eq(paymentAllocation.paymentId, where.paymentId));
  const rows = await tx
    .update(paymentAllocation)
    .set({ reversedAt: at, reversedBy: by })
    .where(and(...conds))
    .returning({ id: paymentAllocation.id });
  return rows.length;
}

/** Statements touched by a payment's active allocations, for locking before a void. */
export async function selectAllocatedStatementIds(tx: Tx, paymentId: string): Promise<string[]> {
  const res = await tx.execute<{ statement_id: string }>(sql`
    SELECT DISTINCT statement_id FROM billing.payment_allocation
     WHERE payment_id = ${paymentId} AND statement_id IS NOT NULL AND reversed_at IS NULL
     ORDER BY statement_id`);
  return res.rows.map((r) => r.statement_id);
}

export async function lockStatements(tx: Tx, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await tx.execute(sql`
    SELECT id FROM billing.statement
     WHERE id IN (${idList(ids)}) ORDER BY id FOR UPDATE`);
}

export async function markPaymentVoided(
  tx: Tx,
  id: string,
  by: string,
  at: Date,
  reason: string,
): Promise<boolean> {
  const rows = await tx
    .update(payment)
    .set({ voidedAt: at, voidedBy: by, voidReason: reason })
    .where(and(eq(payment.id, id), isNull(payment.voidedAt)))
    .returning({ id: payment.id });
  return rows.length === 1;
}

export interface ReceivableRow {
  clientId: string;
  clientName: string | null;
  /** Unpaid statements and receivables added by hand. */
  statements: number;
  outstandingBani: bigint;
  overdueBani: bigint;
  oldestOverdue: string | null;
  creditBani: bigint;
}

/**
 * Per client: what is still owed on approved statements, how much of it is
 * past due on `today`, and the credit (unallocated payments plus
 * overpayments after a downward correction).
 */
export async function selectReceivables(db: DbExecutor, today: string): Promise<ReceivableRow[]> {
  const res = await db.execute<{
    client_id: string;
    client_name: string | null;
    statements: number;
    outstanding_bani: string;
    overdue_bani: string;
    oldest_overdue: string | null;
    credit_bani: string;
  }>(sql`
    WITH s AS (
      -- Statements and receivables added by hand (CRM revision 1, remark 9), each
      -- due on its newest approved deferral's date if any (ADR-085).
      SELECT i.client_id, i.due_date, i.total_bani, i.paid_bani FROM billing.v_item i
    ), owed AS (
      SELECT client_id,
             count(*) FILTER (WHERE paid_bani < total_bani)::int AS statements,
             sum(greatest(total_bani - paid_bani, 0)) AS outstanding,
             sum(greatest(total_bani - paid_bani, 0)) FILTER (WHERE due_date < ${today}::date) AS overdue,
             min(due_date) FILTER (WHERE paid_bani < total_bani AND due_date < ${today}::date) AS oldest,
             sum(greatest(paid_bani - total_bani, 0)) AS overpaid
        FROM s GROUP BY client_id
    ), unallocated AS (
      SELECT p.client_id, sum(p.amount_bani - coalesce(a.allocated, 0)) AS credit
        FROM billing.payment p
        LEFT JOIN (SELECT payment_id, sum(amount_bani) AS allocated FROM billing.payment_allocation
                    WHERE reversed_at IS NULL GROUP BY payment_id) a ON a.payment_id = p.id
       WHERE p.voided_at IS NULL AND p.client_id IS NOT NULL
       GROUP BY p.client_id
    ), names AS (
      SELECT DISTINCT ON (st.client_id) st.client_id, v.snapshot->'document'->'client'->>'legalName' AS name
        FROM billing.statement st JOIN billing.statement_version v ON v.id = st.live_version_id
       ORDER BY st.client_id, st.period_month DESC
    )
    SELECT c.client_id, n.name AS client_name, coalesce(o.statements, 0) AS statements,
           coalesce(o.outstanding, 0)::text AS outstanding_bani,
           coalesce(o.overdue, 0)::text AS overdue_bani,
           o.oldest::text AS oldest_overdue,
           (coalesce(o.overpaid, 0) + coalesce(u.credit, 0))::text AS credit_bani
      FROM (SELECT client_id FROM owed UNION SELECT client_id FROM unallocated) c
      LEFT JOIN owed o ON o.client_id = c.client_id
      LEFT JOIN unallocated u ON u.client_id = c.client_id
      LEFT JOIN names n ON n.client_id = c.client_id
     WHERE coalesce(o.outstanding, 0) > 0 OR coalesce(o.overpaid, 0) + coalesce(u.credit, 0) > 0
     ORDER BY coalesce(o.overdue, 0) DESC, coalesce(o.outstanding, 0) DESC, n.name`);
  return res.rows.map((r) => ({
    clientId: r.client_id,
    clientName: r.client_name,
    statements: r.statements,
    outstandingBani: BigInt(r.outstanding_bani),
    overdueBani: BigInt(r.overdue_bani),
    oldestOverdue: r.oldest_overdue,
    creditBani: BigInt(r.credit_bani),
  }));
}

/** A client's approved statements with their payment state, newest first. */
export async function selectClientStatements(db: DbExecutor, clientId: string, limit: number) {
  const res = await db.execute<{
    id: string;
    number: string | null;
    period_month: string;
    quarterly: boolean;
    issue_date: string | null;
    due_date: string | null;
    total_bani: string;
    paid_bani: string;
    payment_status: string;
  }>(sql`
    SELECT s.id, s.number, s.period_month::text AS period_month, ${coversQuarter("v")} AS quarterly,
           s.issue_date::text AS issue_date,
           s.due_date::text AS due_date, s.total_bani::text AS total_bani,
           s.paid_bani::text AS paid_bani, s.payment_status
      FROM billing.statement s JOIN billing.statement_version v ON v.id = s.live_version_id
     WHERE s.client_id = ${clientId}
     ORDER BY s.period_month DESC, s.number DESC
     LIMIT ${limit}`);
  return res.rows.map((r) => ({
    id: r.id,
    number: r.number,
    periodMonth: r.period_month,
    quarterly: r.quarterly,
    issueDate: r.issue_date,
    dueDate: r.due_date,
    totalBani: BigInt(r.total_bani),
    paidBani: BigInt(r.paid_bani),
    paymentStatus: r.payment_status,
  }));
}

/** Statements and receivables whose `paid_bani` differs from their active allocations (nightly check). */
export async function selectPaidMismatches(db: DbExecutor): Promise<string[]> {
  const res = await db.execute<{ id: string }>(sql`
    SELECT s.id FROM billing.statement s
      LEFT JOIN (SELECT statement_id, sum(amount_bani) AS paid FROM billing.payment_allocation
                  WHERE reversed_at IS NULL AND statement_id IS NOT NULL
                  GROUP BY statement_id) a ON a.statement_id = s.id
     WHERE s.paid_bani <> coalesce(a.paid, 0)
    UNION ALL
    SELECT r.id FROM billing.manual_receivable r
      LEFT JOIN (SELECT receivable_id, sum(amount_bani) AS paid FROM billing.payment_allocation
                  WHERE reversed_at IS NULL AND receivable_id IS NOT NULL
                  GROUP BY receivable_id) a ON a.receivable_id = r.id
     WHERE r.paid_bani <> coalesce(a.paid, 0)`);
  return res.rows.map((r) => r.id);
}

/** Clients with an approved statement or a live receivable added by hand (who can pay). */
export async function selectBilledClientIds(db: DbExecutor): Promise<string[]> {
  const res = await db.execute<{ client_id: string }>(sql`
    SELECT client_id FROM billing.statement WHERE live_version_id IS NOT NULL
    UNION
    SELECT client_id FROM billing.manual_receivable WHERE voided_at IS NULL`);
  return res.rows.map((r) => r.client_id);
}

const MATCHABLE_LIMIT = 5000;

export interface MatchableStatement {
  id: string;
  clientId: string;
  number: string | null;
  /** e-Factura numbers of invoices covering the live version, as `SERIA:digits`. */
  efacturaKeys: string[];
  /** The newest invoice covering the live version, an issued one first: a client's acts of a month share it. */
  invoiceId: string | null;
  periodMonth: string;
  outstandingBani: bigint;
}

/**
 * Approved statements for bank matching (M3): those quoted by number or by
 * an e-Factura number of an invoice covering their live version (paid ones
 * too: a quoted paid statement stops an automatic match), and the open ones
 * of the listed clients. Keys are compared as `SERIA:digits`, leading zeros
 * dropped (bank engine `efacturaKey`).
 */
export async function selectMatchableStatements(
  db: DbExecutor,
  keys: { numbers: readonly string[]; efactura: readonly string[]; clientIds: readonly string[] },
): Promise<MatchableStatement[]> {
  const conds = [];
  if (keys.numbers.length > 0)
    conds.push(
      sql`s.number IN (${sql.join(
        keys.numbers.map((n) => sql`${n}`),
        sql`, `,
      )})`,
    );
  if (keys.efactura.length > 0)
    conds.push(sql`EXISTS (SELECT 1 FROM billing.invoice_statement x
        JOIN billing.efactura_submission e ON e.invoice_id = x.invoice_id
       WHERE x.statement_version_id = s.live_version_id AND e.seria IS NOT NULL
         AND upper(e.seria) || ':' || regexp_replace(e.number, '^0+(?=[0-9])', '')
             IN (${sql.join(
               keys.efactura.map((k) => sql`${k}`),
               sql`, `,
             )}))`);
  if (keys.clientIds.length > 0)
    conds.push(sql`(s.client_id IN (${idList(keys.clientIds)}) AND s.payment_status <> 'paid')`);
  if (conds.length === 0) return [];
  const res = await db.execute<{
    id: string;
    client_id: string;
    number: string | null;
    period_month: string;
    outstanding_bani: string;
    efactura_keys: string[] | null;
    invoice_id: string | null;
  }>(sql`
    SELECT s.id, s.client_id, s.number, s.period_month::text AS period_month,
           (s.total_bani - s.paid_bani)::text AS outstanding_bani,
           (SELECT array_agg(DISTINCT upper(e.seria) || ':' || regexp_replace(e.number, '^0+(?=[0-9])', ''))
              FROM billing.invoice_statement x
              JOIN billing.efactura_submission e ON e.invoice_id = x.invoice_id
             WHERE x.statement_version_id = s.live_version_id AND e.seria IS NOT NULL) AS efactura_keys,
           (SELECT i.id FROM billing.invoice_statement x JOIN billing.invoice i ON i.id = x.invoice_id
             WHERE x.statement_version_id = s.live_version_id
             ORDER BY (i.status = 'draft'), i.version_no DESC LIMIT 1) AS invoice_id
      FROM billing.statement s
     WHERE s.live_version_id IS NOT NULL AND (${sql.join(conds, sql` OR `)})
     ORDER BY s.period_month, s.id
     LIMIT ${MATCHABLE_LIMIT + 1}`);
  // Never decide on a cut list: far beyond today's volume, so fail loudly.
  if (res.rows.length > MATCHABLE_LIMIT) throw new Error("too many statements to match against");
  return res.rows.map((r) => ({
    id: r.id,
    clientId: r.client_id,
    number: r.number,
    efacturaKeys: r.efactura_keys ?? [],
    invoiceId: r.invoice_id,
    periodMonth: r.period_month,
    outstandingBani: BigInt(r.outstanding_bani),
  }));
}

/** The payment a bank line produced and that is not voided (0032 keeps it to one). */
export async function selectActiveBankPayment(db: DbExecutor, bankTransactionId: string) {
  const res = await db.execute<{ id: string; client_id: string | null }>(sql`
    SELECT id, client_id FROM billing.payment
     WHERE bank_transaction_id = ${bankTransactionId} AND voided_at IS NULL`);
  return res.rows[0] ? { id: res.rows[0].id, clientId: res.rows[0].client_id } : undefined;
}
