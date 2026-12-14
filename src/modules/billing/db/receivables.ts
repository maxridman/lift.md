import { and, asc, eq, isNull, sql } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import { manualReceivable, receivableType } from "./schema";

/**
 * Data access for receivable types and receivables added by hand (CRM
 * revision 1, remarks 9 and 10, ADR-074). Lock order for every writer:
 * the payment, then statements (id order), then receivables (id order).
 */

const idList = (ids: readonly string[]) =>
  sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );

export interface ReceivableTypeRow {
  id: string;
  code: string | null;
  name: string;
  archivedAt: Date | null;
}

const typeColumns = {
  id: receivableType.id,
  code: receivableType.code,
  name: receivableType.name,
  archivedAt: receivableType.archivedAt,
};

export async function selectReceivableTypes(db: DbExecutor): Promise<ReceivableTypeRow[]> {
  return db.select(typeColumns).from(receivableType).orderBy(asc(receivableType.name));
}

export async function selectReceivableType(
  db: DbExecutor,
  id: string,
): Promise<ReceivableTypeRow | undefined> {
  const [row] = await db.select(typeColumns).from(receivableType).where(eq(receivableType.id, id));
  return row;
}

export async function insertReceivableType(
  db: DbExecutor,
  row: typeof receivableType.$inferInsert,
) {
  await db.insert(receivableType).values(row);
}

export async function updateReceivableTypeRow(
  db: DbExecutor,
  id: string,
  set: { name: string; archivedAt: Date | null; updatedAt: Date; updatedBy: string },
): Promise<void> {
  await db.update(receivableType).set(set).where(eq(receivableType.id, id));
}

export async function insertManualReceivable(
  db: DbExecutor,
  row: typeof manualReceivable.$inferInsert,
): Promise<void> {
  await db.insert(manualReceivable).values(row);
}

export interface ManualReceivableRow {
  id: string;
  clientId: string;
  typeId: string;
  description: string;
  amountBani: bigint;
  paidBani: bigint;
  issueDate: string;
  dueDate: string;
  voidedAt: Date | null;
}

/** The receivable; with `lock`, FOR UPDATE in a statement of its own (it waits for allocations). */
export async function selectManualReceivable(
  db: DbExecutor,
  id: string,
  lock = false,
): Promise<ManualReceivableRow | undefined> {
  if (lock)
    await db.execute(sql`SELECT 1 FROM billing.manual_receivable WHERE id = ${id} FOR UPDATE`);
  const [row] = await db
    .select({
      id: manualReceivable.id,
      clientId: manualReceivable.clientId,
      typeId: manualReceivable.typeId,
      description: manualReceivable.description,
      amountBani: manualReceivable.amountBani,
      paidBani: manualReceivable.paidBani,
      issueDate: manualReceivable.issueDate,
      dueDate: manualReceivable.dueDate,
      voidedAt: manualReceivable.voidedAt,
    })
    .from(manualReceivable)
    .where(eq(manualReceivable.id, id));
  return row;
}

export async function markReceivableVoided(
  tx: Tx,
  id: string,
  by: string,
  at: Date,
  reason: string,
): Promise<boolean> {
  const rows = await tx
    .update(manualReceivable)
    .set({ voidedAt: at, voidedBy: by, voidReason: reason, updatedAt: at, updatedBy: by })
    .where(and(eq(manualReceivable.id, id), isNull(manualReceivable.voidedAt)))
    .returning({ id: manualReceivable.id });
  return rows.length === 1;
}

export interface OpenReceivable {
  id: string;
  description: string;
  typeId: string;
  issueDate: string;
  dueDate: string;
  totalBani: bigint;
  paidBani: bigint;
}

/**
 * A client's receivables added by hand that still owe something, oldest
 * due first; `lock` takes them FOR UPDATE in id order (after statements).
 */
export async function selectOpenReceivables(
  tx: DbExecutor,
  clientId: string,
  opts: { ids?: readonly string[]; typeId?: string; lock?: boolean } = {},
): Promise<OpenReceivable[]> {
  const where = sql`r.client_id = ${clientId} AND r.voided_at IS NULL
    ${opts.ids ? sql`AND r.id IN (${idList(opts.ids)})` : sql`AND r.paid_bani < r.amount_bani`}
    ${opts.typeId ? sql`AND r.type_id = ${opts.typeId}` : sql``}`;
  if (opts.lock) {
    await tx.execute(
      sql`SELECT r.id FROM billing.manual_receivable r WHERE ${where} ORDER BY r.id FOR UPDATE`,
    );
  }
  const res = await tx.execute<{
    id: string;
    description: string;
    type_id: string;
    issue_date: string;
    due_date: string;
    amount_bani: string;
    paid_bani: string;
  }>(sql`
    SELECT r.id, r.description, r.type_id, r.issue_date::text AS issue_date, r.due_date::text AS due_date,
           r.amount_bani::text AS amount_bani, r.paid_bani::text AS paid_bani
      FROM billing.manual_receivable r
     WHERE ${where}
     ORDER BY r.due_date, r.issue_date, r.id`);
  return res.rows.map((r) => ({
    id: r.id,
    description: r.description,
    typeId: r.type_id,
    issueDate: r.issue_date,
    dueDate: r.due_date,
    totalBani: BigInt(r.amount_bani),
    paidBani: BigInt(r.paid_bani),
  }));
}

export async function lockReceivables(tx: Tx, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await tx.execute(sql`
    SELECT id FROM billing.manual_receivable
     WHERE id IN (${idList(ids)}) ORDER BY id FOR UPDATE`);
}

/** Receivables touched by a payment's active allocations, for locking before a void. */
export async function selectAllocatedReceivableIds(tx: Tx, paymentId: string): Promise<string[]> {
  const res = await tx.execute<{ receivable_id: string }>(sql`
    SELECT DISTINCT receivable_id FROM billing.payment_allocation
     WHERE payment_id = ${paymentId} AND receivable_id IS NOT NULL AND reversed_at IS NULL
     ORDER BY receivable_id`);
  return res.rows.map((r) => r.receivable_id);
}

export interface OpenItemRow {
  kind: "statement" | "receivable";
  id: string;
  clientId: string;
  typeId: string | null;
  /** Statement number, or the receivable's description. */
  label: string | null;
  periodMonth: string | null;
  issueDate: string | null;
  dueDate: string | null;
  totalBani: bigint;
  paidBani: bigint;
}

/** Upper bound of the itemized list; far above today's volume, so it never cuts silently. */
export const OPEN_ITEMS_LIMIT = 2000;

/**
 * Everything still owed, one row per statement or receivable. A statement's
 * type is derived: a monthly servicing statement is Maintenance, a sales
 * milestone statement is Project Contract (ADR-074). The period filter is
 * on the issue date.
 */
export async function selectOpenItems(
  db: DbExecutor,
  f: { typeId?: string; from?: string; to?: string; clientId?: string },
): Promise<OpenItemRow[]> {
  const res = await db.execute<{
    kind: "statement" | "receivable";
    id: string;
    client_id: string;
    type_id: string | null;
    label: string | null;
    period_month: string | null;
    issue_date: string | null;
    due_date: string | null;
    total_bani: string;
    paid_bani: string;
  }>(sql`
    SELECT * FROM (
      SELECT 'statement' AS kind, s.id, s.client_id, t.id AS type_id, s.number AS label,
             s.period_month::text AS period_month, s.issue_date AS issue_on,
             s.issue_date::text AS issue_date, s.due_date::text AS due_date,
             s.total_bani::text AS total_bani, s.paid_bani::text AS paid_bani
        FROM billing.statement s
        LEFT JOIN billing.receivable_type t
          ON t.code = CASE WHEN s.source = 'milestone' THEN 'project_contract' ELSE 'maintenance' END
       WHERE s.live_version_id IS NOT NULL AND s.paid_bani < s.total_bani
      UNION ALL
      SELECT 'receivable', r.id, r.client_id, r.type_id, r.description, NULL, r.issue_date,
             r.issue_date::text, r.due_date::text, r.amount_bani::text, r.paid_bani::text
        FROM billing.manual_receivable r
       WHERE r.voided_at IS NULL AND r.paid_bani < r.amount_bani
    ) items
     WHERE true
       ${f.clientId ? sql`AND items.client_id = ${f.clientId}` : sql``}
       ${f.typeId ? sql`AND items.type_id = ${f.typeId}` : sql``}
       ${f.from ? sql`AND items.issue_on >= ${f.from}::date` : sql``}
       ${f.to ? sql`AND items.issue_on <= ${f.to}::date` : sql``}
     ORDER BY items.due_date NULLS LAST, items.issue_date, items.id
     LIMIT ${OPEN_ITEMS_LIMIT + 1}`);
  if (res.rows.length > OPEN_ITEMS_LIMIT) throw new Error("too many open items to list");
  return res.rows.map((r) => ({
    kind: r.kind,
    id: r.id,
    clientId: r.client_id,
    typeId: r.type_id,
    label: r.label,
    periodMonth: r.period_month,
    issueDate: r.issue_date,
    dueDate: r.due_date,
    totalBani: BigInt(r.total_bani),
    paidBani: BigInt(r.paid_bani),
  }));
}
