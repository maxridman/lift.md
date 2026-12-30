import { and, eq, inArray, sql } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import { PERIOD_LOCK_SQL } from "./billing";
import { billingPeriod, statement, statementLine, statementVersion } from "./schema";

/**
 * Data access for statements and their versions (docs/DATABASE.md section
 * 5). Triggers in 0023 keep non-draft versions and their lines immutable;
 * services authorize first and hold the period lock while generating.
 */

/** Takes the billing-period key exclusively (generation, close, reopen). */
export async function lockPeriodsExclusive(tx: Tx): Promise<void> {
  const { rows } = await tx.execute<{ iso: string }>(
    sql`SELECT pg_advisory_xact_lock(${PERIOD_LOCK_SQL}), current_setting('transaction_isolation') AS iso`,
  );
  if (rows[0]?.iso !== "read committed") {
    throw new Error(`the period lock needs READ COMMITTED, not ${rows[0]?.iso}`);
  }
}

/**
 * Takes the billing-period key shared: status-only moves (e-Factura upload
 * and sync) wait for a running generation, approval or close, and keep the
 * lock order (period key, then statements, versions, invoices).
 */
export async function lockPeriodsShared(tx: Tx): Promise<void> {
  const { rows } = await tx.execute<{ iso: string }>(
    sql`SELECT pg_advisory_xact_lock_shared(${PERIOD_LOCK_SQL}), current_setting('transaction_isolation') AS iso`,
  );
  if (rows[0]?.iso !== "read committed") {
    throw new Error(`the period lock needs READ COMMITTED, not ${rows[0]?.iso}`);
  }
}

export async function selectPeriodStatus(
  db: DbExecutor,
  month: string,
): Promise<"open" | "review" | "closed" | undefined> {
  const [row] = await db
    .select({ status: billingPeriod.status })
    .from(billingPeriod)
    .where(eq(billingPeriod.month, month));
  return row?.status as "open" | "review" | "closed" | undefined;
}

/** Opens the month if new and moves it to review; never touches a closed month. */
export async function markPeriodGenerated(db: DbExecutor, month: string, at: Date): Promise<void> {
  await db
    .insert(billingPeriod)
    .values({ month, status: "review", generatedAt: at })
    .onConflictDoUpdate({
      target: billingPeriod.month,
      set: { status: "review", generatedAt: at },
      setWhere: sql`${billingPeriod.status} <> 'closed'`,
    });
}

/**
 * Back to "not generated" once no statement of the month has a draft or an
 * approved version left (ADR-104). Returns whether it was reset.
 */
export async function resetEmptyPeriod(db: DbExecutor, month: string): Promise<boolean> {
  const rows = await db
    .update(billingPeriod)
    .set({ status: "open", generatedAt: null })
    .where(
      and(
        eq(billingPeriod.month, month),
        eq(billingPeriod.status, "review"),
        sql`NOT EXISTS (
          SELECT 1 FROM billing.statement s
            JOIN billing.statement_version v ON v.statement_id = s.id
           WHERE s.period_month = ${month}::date AND s.source = 'period'
             AND v.status NOT IN ('superseded','cancelled'))`,
      ),
    )
    .returning({ month: billingPeriod.month });
  return rows.length > 0;
}

export interface MonthStatementRow {
  id: string;
  contractId: string;
  /** Null: the whole contract, from before acts were made per address (ADR-115). */
  buildingId: string | null;
  /** Was approved once: its number and debt stay, also when e-Factura rejected it. */
  issued: boolean;
  needsRegeneration: boolean;
  inputsStale: boolean;
  maxVersionNo: number;
  draft: { id: string; inputsHash: string } | null;
  live: { id: string; inputsHash: string } | null;
}

export const inList = (ids: readonly string[]) =>
  sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );

/** A version whose statement covers a quarter, not one month (ADR-113). */
export const coversQuarter = (alias: string) => sql`(${sql.raw(alias)}.snapshot ? 'periodFrom')`;

/** The address an act bills, as its version was computed; null for a whole contract's. */
export const actAddress = (statementAlias: string, versionAlias: string) => sql`
  CASE WHEN ${sql.raw(statementAlias)}.building_id IS NOT NULL
       THEN ${sql.raw(versionAlias)}.snapshot #>> '{units,0,building,address}' END`;

/** The month's statements with their draft and live versions, locked for update. */
export async function selectMonthStatements(
  tx: Tx,
  month: string,
  contractIds?: readonly string[],
): Promise<MonthStatementRow[]> {
  if (contractIds !== undefined && contractIds.length === 0) return [];
  const filter =
    contractIds === undefined ? sql`` : sql`AND s.contract_id IN (${inList(contractIds)})`;
  const { rows } = await tx.execute<{
    id: string;
    contract_id: string;
    building_id: string | null;
    issued: boolean;
    needs_regeneration: boolean;
    inputs_stale: boolean;
    max_version_no: number | null;
    draft_id: string | null;
    draft_hash: string | null;
    live_id: string | null;
    live_hash: string | null;
  }>(sql`
    SELECT s.id, s.contract_id, s.building_id, s.live_version_id IS NOT NULL AS issued,
           s.needs_regeneration, s.inputs_stale,
           (SELECT max(v.version_no) FROM billing.statement_version v WHERE v.statement_id = s.id) AS max_version_no,
           d.id AS draft_id, d.inputs_hash AS draft_hash, l.id AS live_id, l.inputs_hash AS live_hash
      FROM billing.statement s
      LEFT JOIN billing.statement_version d ON d.statement_id = s.id AND d.status = 'draft'
      LEFT JOIN billing.statement_version l ON l.statement_id = s.id
            AND l.status IN ('approved','uploaded','exported','signed','delivered')
     WHERE s.period_month = ${month}::date AND s.source = 'period' ${filter}
     ORDER BY s.id
       FOR NO KEY UPDATE OF s`);
  return rows.map((r) => ({
    id: r.id,
    contractId: r.contract_id,
    buildingId: r.building_id,
    issued: r.issued,
    needsRegeneration: r.needs_regeneration,
    inputsStale: r.inputs_stale,
    maxVersionNo: Number(r.max_version_no ?? 0),
    draft: r.draft_id && r.draft_hash ? { id: r.draft_id, inputsHash: r.draft_hash } : null,
    live: r.live_id && r.live_hash ? { id: r.live_id, inputsHash: r.live_hash } : null,
  }));
}

/**
 * The month's contracts whose act still covers all their addresses, as acts did
 * before ADR-115, and why it can't be split: it was issued, or edits of it
 * (ADR-114) are open or came back and were not settled. Null: only a draft.
 */
export async function selectWholeActs(
  tx: Tx,
  month: string,
  contractIds?: readonly string[],
): Promise<Map<string, "issued" | "edited" | null>> {
  if (contractIds !== undefined && contractIds.length === 0) return new Map();
  const filter =
    contractIds === undefined ? sql`` : sql`AND s.contract_id IN (${inList(contractIds)})`;
  const { rows } = await tx.execute<{ contract_id: string; issued: boolean; edited: boolean }>(sql`
    SELECT * FROM (
      SELECT s.contract_id, s.live_version_id IS NOT NULL AS issued,
             EXISTS (SELECT 1 FROM billing.statement_version v
                      WHERE v.statement_id = s.id AND v.status = 'draft') AS has_draft,
             coalesce((SELECT e.status IN ('draft','sent') OR (e.status = 'returned' AND NOT EXISTS (
                         SELECT 1 FROM billing.act_check c
                          WHERE c.statement_id = s.id AND c.checked_at > e.decided_at))
                         FROM billing.act_edit_set e WHERE e.statement_id = s.id
                        ORDER BY e.id DESC LIMIT 1), false) AS edited
        FROM billing.statement s
       WHERE s.period_month = ${month}::date AND s.source = 'period'
         AND s.building_id IS NULL ${filter}) w
     WHERE issued OR has_draft OR edited`);
  return new Map(
    rows.map((r) => [r.contract_id, r.issued ? "issued" : r.edited ? "edited" : null] as const),
  );
}

export async function insertStatements(
  db: DbExecutor,
  rows: (typeof statement.$inferInsert)[],
): Promise<void> {
  if (rows.length > 0) await db.insert(statement).values(rows);
}

export async function insertVersions(
  db: DbExecutor,
  rows: (typeof statementVersion.$inferInsert)[],
): Promise<void> {
  if (rows.length > 0) await db.insert(statementVersion).values(rows);
}

export async function insertLines(
  db: DbExecutor,
  rows: (typeof statementLine.$inferInsert)[],
): Promise<void> {
  // Postgres takes at most 65535 parameters per statement: about 20 a row.
  for (let i = 0; i < rows.length; i += 1000) {
    await db.insert(statementLine).values(rows.slice(i, i + 1000));
  }
}

export async function deleteDraftLines(db: DbExecutor, versionIds: readonly string[]) {
  if (versionIds.length === 0) return;
  await db.delete(statementLine).where(inArray(statementLine.statementVersionId, versionIds));
}

export async function updateDraftVersion(
  db: DbExecutor,
  id: string,
  set: Pick<
    typeof statementVersion.$inferInsert,
    | "netBani"
    | "vatBani"
    | "totalBani"
    | "inputsHash"
    | "engineVersion"
    | "warnings"
    | "snapshot"
    | "updatedAt"
    | "updatedBy"
  >,
): Promise<void> {
  await db
    .update(statementVersion)
    .set(set)
    .where(and(eq(statementVersion.id, id), eq(statementVersion.status, "draft")));
}

export async function cancelDraftVersions(
  db: DbExecutor,
  ids: readonly string[],
  at: Date,
  by: string,
): Promise<void> {
  if (ids.length === 0) return;
  await db
    .update(statementVersion)
    .set({ status: "cancelled", updatedAt: at, updatedBy: by })
    .where(and(inArray(statementVersion.id, ids), eq(statementVersion.status, "draft")));
}

/** Sets the regeneration flags: bookkeeping, not a change of the statement (no updated_*). */
export async function setStatementFlags(
  db: DbExecutor,
  ids: readonly string[],
  flags: { needsRegeneration?: boolean; inputsStale?: boolean },
): Promise<void> {
  if (ids.length === 0) return;
  await db.update(statement).set(flags).where(inArray(statement.id, ids));
}

export type AffectedKey =
  | { contractId: string; fromMonth: string }
  | { elevatorId: string; fromMonth: string }
  | { buildingId: string; fromMonth: string };

/**
 * Statements of open months from `fromMonth` on that may depend on a changed
 * input: by contract, or by an elevator or building on their draft or live
 * version's lines. Returns (month as YYYY-MM, contract) pairs.
 */
export async function selectAffectedStatements(
  db: DbExecutor,
  key: AffectedKey,
): Promise<{ month: string; contractId: string }[]> {
  const onLines = (column: ReturnType<typeof sql>) => sql`EXISTS (
      SELECT 1 FROM billing.statement_line li
        JOIN billing.statement_version v ON v.id = li.statement_version_id
       WHERE v.statement_id = s.id AND v.status NOT IN ('superseded','cancelled') AND ${column})`;
  const match =
    "elevatorId" in key
      ? onLines(sql`li.elevator_id = ${key.elevatorId}::uuid`)
      : "buildingId" in key
        ? onLines(sql`li.building_id = ${key.buildingId}::uuid`)
        : sql`s.contract_id = ${key.contractId}::uuid`;
  const { rows } = await db.execute<{ month: string; contract_id: string }>(sql`
    SELECT to_char(s.period_month, 'YYYY-MM') AS month, s.contract_id
      FROM billing.statement s JOIN billing.billing_period p ON p.month = s.period_month
     WHERE p.status <> 'closed' AND s.source = 'period'
       AND s.period_month >= date_trunc('month', ${key.fromMonth}::date)::date
       AND ${match}
     ORDER BY 1, 2`);
  return rows.map((r) => ({ month: r.month, contractId: r.contract_id }));
}

/** Counts for the month checklist (docs/ARCHITECTURE.md section 5.6). */
export async function countMonthStatements(db: DbExecutor, month: string) {
  const { rows } = await db.execute<{
    statements: number;
    drafts: number;
    live: number;
    needs_regeneration: number;
    inputs_stale: number;
    no_vat_rule: number;
    zero_fee: number;
    total_bani: string;
    month_total_bani: string;
  }>(sql`
    SELECT count(DISTINCT s.id) FILTER (WHERE v.id IS NOT NULL)::int AS statements,
           count(*) FILTER (WHERE v.status = 'draft')::int AS drafts,
           count(*) FILTER (WHERE v.status IN ('approved','uploaded','exported','signed','delivered'))::int AS live,
           count(DISTINCT s.id) FILTER (WHERE s.needs_regeneration)::int AS needs_regeneration,
           count(DISTINCT s.id) FILTER (WHERE s.inputs_stale)::int AS inputs_stale,
           count(*) FILTER (WHERE v.status = 'draft' AND v.warnings @> '[{"code":"NO_VAT_RULE"}]')::int AS no_vat_rule,
           count(*) FILTER (WHERE v.status = 'draft' AND v.warnings @> '[{"code":"ZERO_FEE"}]')::int AS zero_fee,
           coalesce(sum(v.total_bani) FILTER (WHERE v.status = 'draft'), 0)::text AS total_bani,
           (SELECT coalesce(sum(cur.total_bani), 0)
              FROM (SELECT DISTINCT ON (cv.statement_id) cv.total_bani
                      FROM billing.statement cs
                      JOIN billing.statement_version cv ON cv.statement_id = cs.id
                     WHERE cs.period_month = ${month}::date AND cs.source = 'period'
                       AND cv.status NOT IN ('superseded','cancelled')
                     ORDER BY cv.statement_id, cv.version_no DESC) cur)::text AS month_total_bani
      FROM billing.statement s
      LEFT JOIN billing.statement_version v ON v.statement_id = s.id
            AND v.status NOT IN ('superseded','cancelled')
     WHERE s.period_month = ${month}::date AND s.source = 'period'`);
  const r = rows[0]!;
  return {
    statements: Number(r.statements),
    drafts: Number(r.drafts),
    live: Number(r.live),
    needsRegeneration: Number(r.needs_regeneration),
    inputsStale: Number(r.inputs_stale),
    noVatRule: Number(r.no_vat_rule),
    zeroFee: Number(r.zero_fee),
    draftTotalBani: BigInt(r.total_bani),
    /** Each statement counted once, at its newest version (draft or approved). */
    monthTotalBani: BigInt(r.month_total_bani),
  };
}

export async function selectPeriod(db: DbExecutor, month: string) {
  const [row] = await db.select().from(billingPeriod).where(eq(billingPeriod.month, month));
  return row;
}

/** Recent months with their statement counts, newest first. */
export async function selectPeriodSummaries(db: DbExecutor, limit: number) {
  const { rows } = await db.execute<{
    month: string;
    status: string;
    generated_at: string | null;
    closed_at: string | null;
    statements: number;
    drafts: number;
    live: number;
    sent: number;
    flagged: number;
    total_bani: string;
  }>(sql`
    SELECT to_char(p.month, 'YYYY-MM') AS month, p.status,
           to_json(p.generated_at) #>> '{}' AS generated_at, to_json(p.closed_at) #>> '{}' AS closed_at,
           count(DISTINCT s.id) FILTER (WHERE v.id IS NOT NULL)::int AS statements,
           count(v.id) FILTER (WHERE v.status = 'draft')::int AS drafts,
           count(v.id) FILTER (WHERE v.status IN ('approved','uploaded','exported','signed','delivered'))::int AS live,
           count(v.id) FILTER (WHERE v.status IN ('uploaded','exported','signed','delivered'))::int AS sent,
           count(DISTINCT s.id) FILTER (WHERE v.id IS NOT NULL AND (s.needs_regeneration OR s.inputs_stale))::int AS flagged,
           coalesce(sum(v.total_bani) FILTER (WHERE v.status = 'draft'
             OR (v.status <> 'draft' AND NOT EXISTS (SELECT 1 FROM billing.statement_version d
                  WHERE d.statement_id = s.id AND d.status = 'draft'))), 0)::text AS total_bani
      FROM billing.billing_period p
      LEFT JOIN billing.statement s ON s.period_month = p.month AND s.source = 'period'
      LEFT JOIN billing.statement_version v ON v.statement_id = s.id
            AND v.status NOT IN ('superseded','cancelled')
     GROUP BY p.month ORDER BY p.month DESC LIMIT ${limit}`);
  return rows.map((r) => ({
    month: r.month,
    status: r.status as "open" | "review" | "closed",
    generatedAt: r.generated_at,
    closedAt: r.closed_at,
    statements: Number(r.statements),
    drafts: Number(r.drafts),
    live: Number(r.live),
    sent: Number(r.sent),
    flagged: Number(r.flagged),
    totalBani: BigInt(r.total_bani),
  }));
}

export interface StatementReviewRow {
  id: string;
  contractId: string;
  /** The act's address (ADR-115); null when it covers the whole contract. */
  address: string | null;
  clientId: string;
  number: string | null;
  versionId: string;
  versionNo: number;
  status: string;
  netBani: bigint;
  vatBani: bigint;
  totalBani: bigint;
  warnings: { code: string; ref: string }[];
  needsRegeneration: boolean;
  inputsStale: boolean;
  elevators: number;
  idleDays: number;
  /** What stopped days took off the fees, before VAT (fee for the covered days minus the billed fee). */
  idleDeductionBani: bigint;
  parts: number;
  previousTotalBani: bigint | null;
  /** Covers a quarter; its previous total is the quarter before's (ADR-113). */
  quarterly: boolean;
}

/**
 * The month's statements for review: each with its current version (the
 * draft if there is one, else the live one), line facts and the total of the
 * period before for the same contract: the month, or for a quarter the quarter
 * (none when the contract changed between the two).
 */
export async function selectReviewRows(
  db: DbExecutor,
  month: string,
): Promise<StatementReviewRow[]> {
  const { rows } = await db.execute<{
    id: string;
    contract_id: string;
    address: string | null;
    client_id: string;
    number: string | null;
    version_id: string;
    version_no: number;
    status: string;
    net_bani: string;
    vat_bani: string;
    total_bani: string;
    warnings: { code: string; ref: string }[];
    needs_regeneration: boolean;
    inputs_stale: boolean;
    elevators: number;
    idle_days: number;
    idle_deduction: string;
    parts: number;
    previous_total: string | null;
    quarterly: boolean;
  }>(sql`
    WITH cur AS (
      SELECT DISTINCT ON (v.statement_id) v.*
        FROM billing.statement_version v JOIN billing.statement s ON s.id = v.statement_id
       WHERE s.period_month = ${month}::date AND s.source = 'period'
         AND v.status NOT IN ('superseded','cancelled')
       ORDER BY v.statement_id, (v.status = 'draft') DESC, v.version_no DESC)
    SELECT s.id, s.contract_id, s.client_id, s.number, ${actAddress("s", "c")} AS address,
           c.id AS version_id, c.version_no, c.status,
           c.net_bani::text, c.vat_bani::text, c.total_bani::text, c.warnings,
           s.needs_regeneration, s.inputs_stale, ${coversQuarter("c")} AS quarterly,
           (SELECT count(*)::int FROM billing.statement_line l
             WHERE l.statement_version_id = c.id AND l.kind = 'service_fee') AS elevators,
           (SELECT coalesce(sum((l.calculation->>'idleDays')::int), 0)::int FROM billing.statement_line l
             WHERE l.statement_version_id = c.id AND l.kind = 'service_fee') AS idle_days,
           (SELECT coalesce(sum((l.calculation->>'baseFeeBani')::bigint - l.net_bani), 0)::text
              FROM billing.statement_line l
             WHERE l.statement_version_id = c.id AND l.kind = 'service_fee'
               AND l.calculation->'override' IS NULL
               AND (l.calculation->>'idleDays')::int > 0) AS idle_deduction,
           (SELECT count(*)::int FROM billing.statement_line l
             WHERE l.statement_version_id = c.id AND l.kind = 'spare_part') AS parts,
           -- Last time all addresses may still have been on one act: then this one's lines of it.
           (SELECT CASE WHEN ps.building_id IS NOT DISTINCT FROM s.building_id THEN pv.total_bani::text
                        ELSE (SELECT sum(pl.total_bani)::text FROM billing.statement_line pl
                               WHERE pl.statement_version_id = pv.id
                                 AND pl.building_id = s.building_id) END
              FROM billing.statement ps
              JOIN billing.statement_version pv ON pv.statement_id = ps.id
             WHERE ps.contract_id = s.contract_id
               AND (ps.building_id IS NULL OR ps.building_id = s.building_id)
               AND ps.period_month = (${month}::date
                 - CASE WHEN ${coversQuarter("c")} THEN interval '3 months' ELSE interval '1 month' END)::date
               AND ${coversQuarter("pv")} = ${coversQuarter("c")}
               AND ps.source = 'period'
               AND pv.status NOT IN ('superseded','cancelled')
             ORDER BY ps.building_id IS NULL, (pv.status = 'draft') ASC, pv.version_no DESC LIMIT 1) AS previous_total
      FROM billing.statement s JOIN cur c ON c.statement_id = s.id
     WHERE s.period_month = ${month}::date AND s.source = 'period'
     ORDER BY s.client_id, s.contract_id, address, s.id`);
  return rows.map((r) => ({
    id: r.id,
    contractId: r.contract_id,
    address: r.address,
    clientId: r.client_id,
    number: r.number,
    versionId: r.version_id,
    versionNo: Number(r.version_no),
    status: r.status,
    netBani: BigInt(r.net_bani),
    vatBani: BigInt(r.vat_bani),
    totalBani: BigInt(r.total_bani),
    warnings: r.warnings,
    needsRegeneration: r.needs_regeneration,
    inputsStale: r.inputs_stale,
    elevators: Number(r.elevators),
    idleDays: Number(r.idle_days),
    idleDeductionBani: BigInt(r.idle_deduction),
    parts: Number(r.parts),
    previousTotalBani: r.previous_total === null ? null : BigInt(r.previous_total),
    quarterly: r.quarterly,
  }));
}

export async function selectStatement(db: DbExecutor, id: string) {
  const [row] = await db.select().from(statement).where(eq(statement.id, id));
  return row;
}

export async function selectVersions(db: DbExecutor, statementId: string) {
  return db
    .select({
      id: statementVersion.id,
      versionNo: statementVersion.versionNo,
      status: statementVersion.status,
      netBani: statementVersion.netBani,
      vatBani: statementVersion.vatBani,
      totalBani: statementVersion.totalBani,
      warnings: statementVersion.warnings,
      issueDate: statementVersion.issueDate,
      dueDate: statementVersion.dueDate,
      correctionReason: statementVersion.correctionReason,
      approvedAt: statementVersion.approvedAt,
      updatedAt: statementVersion.updatedAt,
      pdfFileId: statementVersion.pdfFileId,
      snapshot: statementVersion.snapshot,
    })
    .from(statementVersion)
    .where(eq(statementVersion.statementId, statementId))
    .orderBy(sql`${statementVersion.versionNo} DESC`);
}

export async function selectLines(db: DbExecutor, versionId: string) {
  return db
    .select()
    .from(statementLine)
    .where(eq(statementLine.statementVersionId, versionId))
    .orderBy(statementLine.lineNo);
}

/** Opens a month for a document issued in it (a milestone statement) if it isn't there yet. */
export async function ensurePeriod(tx: Tx, month: string): Promise<void> {
  await tx.execute(sql`
    INSERT INTO billing.billing_period (month) VALUES (${month}::date) ON CONFLICT DO NOTHING`);
}

/** Number, total and payment status of the given statements (M8 milestone lists). */
export async function selectStatementSummaries(db: DbExecutor, ids: readonly string[]) {
  if (ids.length === 0) return [];
  return db
    .select({
      id: statement.id,
      number: statement.number,
      totalBani: statement.totalBani,
      paidBani: statement.paidBani,
      paymentStatus: statement.paymentStatus,
    })
    .from(statement)
    .where(inArray(statement.id, [...ids]));
}
