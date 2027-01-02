import { and, desc, eq, sql, type SQL } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import { type Department, dueDeferral } from "./schema";

/**
 * Renegotiated due dates (CRM revision 2 PR H, ADR-085). Lock order for a
 * decision: the deferral row only (the item is read, never changed).
 */
export type DeferralRow = typeof dueDeferral.$inferSelect;

/** One open item as billing.v_item sees it, for a new deferral. */
export interface DeferrableItem {
  kind: "statement" | "receivable";
  id: string;
  clientId: string;
  label: string | null;
  dueDate: string | null;
  totalBani: bigint;
  paidBani: bigint;
  department: Department;
}

export async function selectItem(
  db: DbExecutor,
  kind: "statement" | "receivable",
  id: string,
): Promise<DeferrableItem | null> {
  const { rows } = await db.execute<{
    kind: "statement" | "receivable";
    id: string;
    client_id: string;
    label: string | null;
    due_date: string | null;
    total_bani: string;
    paid_bani: string;
    department: Department;
  }>(sql`
    SELECT kind, id, client_id, label, due_date::text AS due_date,
           total_bani::text AS total_bani, paid_bani::text AS paid_bani, department
      FROM billing.v_item WHERE kind = ${kind} AND id = ${id}`);
  const r = rows[0];
  return r
    ? {
        kind: r.kind,
        id: r.id,
        clientId: r.client_id,
        label: r.label,
        dueDate: r.due_date,
        totalBani: BigInt(r.total_bani),
        paidBani: BigInt(r.paid_bani),
        department: r.department,
      }
    : null;
}

/** Holds the statement as it is until the request is saved. */
export async function lockStatement(tx: Tx, id: string): Promise<void> {
  await tx.execute(sql`SELECT 1 FROM billing.statement WHERE id = ${id}::uuid FOR NO KEY UPDATE`);
}

export async function insertDeferral(tx: Tx, row: typeof dueDeferral.$inferInsert): Promise<void> {
  await tx.insert(dueDeferral).values(row);
}

export async function selectDeferral(
  db: DbExecutor,
  id: string,
  opts: { lock?: boolean } = {},
): Promise<DeferralRow | null> {
  const query = db.select().from(dueDeferral).where(eq(dueDeferral.id, id));
  const [row] = await (opts.lock ? query.for("update") : query);
  return row ?? null;
}

export async function decideDeferralRow(
  tx: Tx,
  id: string,
  set: { status: "approved" | "rejected"; decidedBy: string; decidedAt: Date; note: string | null },
): Promise<void> {
  await tx
    .update(dueDeferral)
    .set({
      status: set.status,
      decidedBy: set.decidedBy,
      decidedAt: set.decidedAt,
      decisionNote: set.note,
      version: sql`${dueDeferral.version} + 1`,
    })
    .where(eq(dueDeferral.id, id));
}

/** Deferrals, newest first: a client's whole history, or every open request. */
export async function selectDeferrals(
  db: DbExecutor,
  f: { clientId?: string; status?: DeferralRow["status"]; limit: number },
): Promise<DeferralRow[]> {
  const where: SQL[] = [];
  if (f.clientId) where.push(eq(dueDeferral.clientId, f.clientId));
  if (f.status) where.push(eq(dueDeferral.status, f.status));
  return db
    .select()
    .from(dueDeferral)
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(dueDeferral.requestedAt), desc(dueDeferral.id))
    .limit(f.limit);
}

/** Statement numbers and receivable descriptions, by item id. */
export async function selectItemLabels(
  db: DbExecutor,
  ids: readonly string[],
): Promise<Map<string, string | null>> {
  if (ids.length === 0) return new Map();
  const { rows } = await db.execute<{ id: string; label: string | null }>(sql`
    SELECT id, label FROM billing.v_item
     WHERE id IN (${sql.join(
       ids.map((id) => sql`${id}`),
       sql`, `,
     )})`);
  return new Map(rows.map((r) => [r.id, r.label]));
}
