import { and, eq, inArray, sql } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import { actCheck, actEditSet, type ActEditStatus } from "./schema";

/** Data access for edits of draft acts (ADR-114). Changes run under the period key. */

export type ActEditSetRow = typeof actEditSet.$inferSelect;
const OPEN: ActEditStatus[] = ["draft", "sent"];

export async function insertActEditSet(db: DbExecutor, row: typeof actEditSet.$inferInsert) {
  await db.insert(actEditSet).values(row);
}

/** Changes an open set; undefined when it moved on since `version` was read. */
export async function updateActEditSet(
  tx: Tx,
  key: { id: string; version: number },
  set: Partial<typeof actEditSet.$inferInsert>,
): Promise<ActEditSetRow | undefined> {
  const [row] = await tx
    .update(actEditSet)
    .set({ ...set, version: key.version + 1 })
    .where(
      and(
        eq(actEditSet.id, key.id),
        eq(actEditSet.version, key.version),
        inArray(actEditSet.status, OPEN),
      ),
    )
    .returning();
  return row;
}

export async function selectOpenActEditSet(
  tx: Tx,
  statementId: string,
): Promise<ActEditSetRow | undefined> {
  const [row] = await tx
    .select()
    .from(actEditSet)
    .where(and(eq(actEditSet.statementId, statementId), inArray(actEditSet.status, OPEN)))
    .for("update");
  return row;
}

export async function selectActEditSet(tx: Tx, id: string): Promise<ActEditSetRow | undefined> {
  const [row] = await tx.select().from(actEditSet).where(eq(actEditSet.id, id)).for("update");
  return row;
}

export interface ActRow {
  statementId: string;
  contractId: string;
  /** The act's address; null when it covers the whole contract (ADR-115). */
  buildingId: string | null;
  /** The contract has other acts this month, one per address. */
  oneOfSeveral: boolean;
  clientId: string;
  /** "YYYY-MM". */
  month: string;
  number: string | null;
  /** The draft as computed last; null when it was deleted while edits were open. */
  draft: {
    inputsHash: string;
    netBani: bigint;
    totalBani: bigint;
    snapshot: unknown;
    lines: { sourceId: string; netBani: string; idleDays: number }[];
  } | null;
  /** The approved version a correction's draft would replace. */
  approved: { netBani: bigint; totalBani: bigint } | null;
  needsRegeneration: boolean;
  checkedHash: string | null;
  checkedAt: Date | null;
}

/** The drafts of a month, and acts whose edits are still open; or the given acts. */
export async function selectActRows(
  db: DbExecutor,
  filter: { monthStart: string } | { statementIds: readonly string[] },
): Promise<ActRow[]> {
  const where =
    "monthStart" in filter
      ? sql`s.period_month = ${filter.monthStart}::date AND (d.id IS NOT NULL OR EXISTS (
          SELECT 1 FROM billing.act_edit_set e
           WHERE e.statement_id = s.id AND e.status IN ('draft','sent')))`
      : sql`s.id = ANY(${sql.param(`{${filter.statementIds.join(",")}}`)}::uuid[])`;
  const { rows } = await db.execute<{
    id: string;
    contract_id: string;
    building_id: string | null;
    one_of_several: boolean;
    client_id: string;
    month: string;
    number: string | null;
    inputs_hash: string | null;
    net_bani: string;
    total_bani: string;
    snapshot: unknown;
    lines: { sourceId: string; netBani: string; idleDays: number }[] | null;
    approved_net_bani: string | null;
    approved_total_bani: string | null;
    needs_regeneration: boolean;
    checked_hash: string | null;
    checked_at: string | null;
  }>(sql`
    SELECT s.id, s.contract_id, s.building_id, s.client_id,
           EXISTS (SELECT 1 FROM billing.statement o
                    WHERE o.contract_id = s.contract_id AND o.period_month = s.period_month
                      AND o.source = 'period' AND o.id <> s.id
                      AND (o.live_version_id IS NOT NULL OR EXISTS (
                            SELECT 1 FROM billing.statement_version v
                             WHERE v.statement_id = o.id AND v.status = 'draft'))) AS one_of_several,
           to_char(s.period_month, 'YYYY-MM') AS month, s.number,
           d.inputs_hash, d.net_bani::text, d.total_bani::text, d.snapshot,
           (SELECT jsonb_agg(jsonb_build_object('sourceId', l.source_id, 'netBani', l.net_bani::text,
                     'idleDays', coalesce((l.calculation->>'idleDays')::int, 0)))
              FROM billing.statement_line l
             WHERE l.statement_version_id = d.id AND l.kind = 'service_fee') AS lines,
           l.net_bani::text AS approved_net_bani, l.total_bani::text AS approved_total_bani,
           s.needs_regeneration, c.inputs_hash AS checked_hash,
           c.checked_at
      FROM billing.statement s
      LEFT JOIN billing.statement_version d ON d.statement_id = s.id AND d.status = 'draft'
      LEFT JOIN billing.statement_version l ON l.statement_id = s.id
            AND l.status IN ('approved','uploaded','exported','signed','delivered')
      LEFT JOIN billing.act_check c ON c.statement_id = s.id
     WHERE s.source = 'period' AND ${where}
     ORDER BY s.client_id, s.contract_id, d.snapshot #>> '{units,0,building,address}', s.id`);
  return rows.map((r) => ({
    statementId: r.id,
    contractId: r.contract_id,
    buildingId: r.building_id,
    oneOfSeveral: r.one_of_several,
    clientId: r.client_id,
    month: r.month,
    number: r.number,
    draft:
      r.inputs_hash === null
        ? null
        : {
            inputsHash: r.inputs_hash,
            netBani: BigInt(r.net_bani),
            totalBani: BigInt(r.total_bani),
            snapshot: r.snapshot,
            lines: r.lines ?? [],
          },
    approved:
      r.approved_net_bani === null
        ? null
        : { netBani: BigInt(r.approved_net_bani), totalBani: BigInt(r.approved_total_bani!) },
    needsRegeneration: r.needs_regeneration,
    checkedHash: r.checked_hash,
    checkedAt: r.checked_at === null ? null : new Date(r.checked_at),
  }));
}

/** Each act's newest set that still matters: open, or returned and not taken up again. */
export async function selectCurrentActEditSets(
  db: DbExecutor,
  statementIds: readonly string[],
): Promise<ActEditSetRow[]> {
  if (statementIds.length === 0) return [];
  const rows = await db
    .selectDistinctOn([actEditSet.statementId])
    .from(actEditSet)
    .where(inArray(actEditSet.statementId, [...statementIds]))
    .orderBy(actEditSet.statementId, sql`${actEditSet.id} DESC`);
  return rows.filter((r) => r.status !== "applied" && r.status !== "withdrawn");
}

/** Edits waiting for the Head of Servicing. */
export async function countSentActEditSets(db: DbExecutor): Promise<number> {
  return db.$count(actEditSet, eq(actEditSet.status, "sent"));
}

/**
 * Acts of months still open whose latest edits came back with a reason, and
 * the oldest of those months. As on the acts page: only acts still in draft,
 * and not those checked again since (they stay as they are).
 */
export async function countReturnedActEditSets(
  db: DbExecutor,
): Promise<{ n: number; month: string | null }> {
  const { rows } = await db.execute<{ n: number; month: string | null }>(sql`
    SELECT count(*)::int AS n, to_char(min(latest.month), 'YYYY-MM') AS month
      FROM (SELECT DISTINCT ON (e.statement_id)
                   e.statement_id, e.status, e.decided_at, p.month
              FROM billing.act_edit_set e
              JOIN billing.statement s ON s.id = e.statement_id
              JOIN billing.billing_period p ON p.month = s.period_month AND p.status <> 'closed'
             ORDER BY e.statement_id, e.id DESC) latest
      JOIN billing.statement_version d
        ON d.statement_id = latest.statement_id AND d.status = 'draft'
     WHERE latest.status = 'returned'
       AND NOT EXISTS (SELECT 1 FROM billing.act_check c
                        WHERE c.statement_id = latest.statement_id
                          AND c.inputs_hash = d.inputs_hash
                          AND c.checked_at > latest.decided_at)`);
  return rows[0]!;
}

/** What waits for the Head of Servicing, oldest month first. */
export async function selectSentActEditSets(db: DbExecutor, limit: number) {
  return db
    .select()
    .from(actEditSet)
    .where(eq(actEditSet.status, "sent"))
    .orderBy(actEditSet.sentAt, actEditSet.id)
    .limit(limit);
}

export async function selectOpenEditStatements(
  db: DbExecutor,
  statementIds: readonly string[],
): Promise<Set<string>> {
  if (statementIds.length === 0) return new Set();
  const rows = await db
    .select({ statementId: actEditSet.statementId })
    .from(actEditSet)
    .where(
      and(inArray(actEditSet.statementId, [...statementIds]), inArray(actEditSet.status, OPEN)),
    );
  return new Set(rows.map((r) => r.statementId));
}

export async function setActCheck(db: DbExecutor, row: typeof actCheck.$inferInsert) {
  await db
    .insert(actCheck)
    .values(row)
    .onConflictDoUpdate({
      target: actCheck.statementId,
      set: { inputsHash: row.inputsHash, checkedBy: row.checkedBy, checkedAt: row.checkedAt },
    });
}

export async function clearActCheck(db: DbExecutor, statementId: string) {
  await db.update(actCheck).set({ inputsHash: "" }).where(eq(actCheck.statementId, statementId));
}

/**
 * True when a statement of works was ever generated for the contract. A deleted
 * draft counts too, or deleting it would open the way around the approval.
 */
export async function contractHasAct(db: DbExecutor, contractId: string): Promise<boolean> {
  const { rows } = await db.execute<{ found: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM billing.statement s
       WHERE s.contract_id = ${contractId}::uuid AND s.source = 'period') AS found`);
  return rows[0]!.found;
}

/** The same for any contract that billed an elevator of the building. */
export async function buildingHasAct(db: DbExecutor, buildingId: string): Promise<boolean> {
  const { rows } = await db.execute<{ found: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM billing.statement_line l
        JOIN billing.statement_version v ON v.id = l.statement_version_id
        JOIN billing.statement s ON s.id = v.statement_id
       WHERE l.building_id = ${buildingId}::uuid AND s.source = 'period') AS found`);
  return rows[0]!.found;
}
