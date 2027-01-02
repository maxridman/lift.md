import { and, asc, eq, gt, inArray, type SQL, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { statement, statementLine, statementVersion } from "./schema";

/** Statement versions in id order, a page at a time (`billing:reproduce`). */
export async function selectVersionsPage(
  db: DbExecutor,
  f: { month?: string; after?: string; limit: number },
) {
  // Milestone statements (M8) have their own engine, billing-milestone@1.
  const where: SQL[] = [eq(statement.source, "period")];
  if (f.month) where.push(eq(statement.periodMonth, `${f.month}-01`));
  if (f.after) where.push(gt(statementVersion.id, f.after));
  return db
    .select({
      id: statementVersion.id,
      statementId: statementVersion.statementId,
      periodMonth: statement.periodMonth,
      versionNo: statementVersion.versionNo,
      status: statementVersion.status,
      netBani: statementVersion.netBani,
      vatBani: statementVersion.vatBani,
      totalBani: statementVersion.totalBani,
      inputsHash: statementVersion.inputsHash,
      snapshot: statementVersion.snapshot,
    })
    .from(statementVersion)
    .innerJoin(statement, eq(statement.id, statementVersion.statementId))
    .where(where.length > 0 ? and(...where) : undefined)
    .orderBy(asc(statementVersion.id))
    .limit(f.limit);
}

export async function selectLinesOfVersions(db: DbExecutor, versionIds: readonly string[]) {
  if (versionIds.length === 0) return [];
  return db
    .select()
    .from(statementLine)
    .where(inArray(statementLine.statementVersionId, [...versionIds]))
    .orderBy(asc(statementLine.statementVersionId), asc(statementLine.lineNo));
}

export interface ComparisonRow {
  statementId: string;
  clientId: string;
  number: string | null;
  status: string;
  versionNo: number;
  contractNumber: string | null;
  lineNo: number | null;
  kind: string | null;
  elevatorCode: string | null;
  address: string | null;
  description: string | null;
  billableDays: number | null;
  idleDays: number | null;
  quantity: string | null;
  unit: string | null;
  unitPriceBani: bigint | null;
  netBani: bigint | null;
  vatRateBp: number | null;
  vatBani: bigint | null;
  totalBani: bigint | null;
}

/**
 * One row per line of each statement's newest version in the month (a
 * statement without lines gives one row), for the parallel-run comparison.
 * Contract number, elevator code and address come from the version's own
 * input, as the statement was computed.
 */
export async function selectComparisonRows(
  db: DbExecutor,
  month: string,
): Promise<ComparisonRow[]> {
  const res = await db.execute<Record<string, string | number | null>>(sql`
    SELECT s.id AS statement_id, s.client_id, s.number, v.status, v.version_no,
           v.snapshot->'contract'->>'number' AS contract_number,
           li.line_no, li.kind, li.description, li.quantity::text AS quantity, li.unit,
           li.unit_price_bani::text AS unit_price_bani, li.net_bani::text AS net_bani,
           li.vat_rate_bp, li.vat_bani::text AS vat_bani, li.total_bani::text AS total_bani,
           (li.calculation->>'billableDays')::int AS billable_days,
           (li.calculation->>'idleDays')::int AS idle_days,
           u.unit->>'elevatorCode' AS elevator_code,
           u.unit->'building'->>'address' AS address
      FROM billing.statement s
      JOIN LATERAL (
        SELECT * FROM billing.statement_version sv
         WHERE sv.statement_id = s.id AND sv.status <> 'cancelled'
         ORDER BY sv.version_no DESC LIMIT 1
      ) v ON true
      LEFT JOIN billing.statement_line li ON li.statement_version_id = v.id
      LEFT JOIN LATERAL (
        SELECT e AS unit FROM jsonb_array_elements(v.snapshot->'units') e
         WHERE e->>'elevatorId' = li.elevator_id::text LIMIT 1
      ) u ON true
     -- A split act's lines are on the acts that replaced it (ADR-115).
     WHERE s.period_month = ${`${month}-01`}::date AND s.source = 'period' AND s.split_at IS NULL
     ORDER BY s.client_id, contract_number, s.id, li.line_no`);
  const big = (v: unknown) => (v === null || v === undefined ? null : BigInt(String(v)));
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const str = (v: unknown) => (v === null || v === undefined ? null : String(v));
  return res.rows.map((r) => ({
    statementId: String(r.statement_id),
    clientId: String(r.client_id),
    number: str(r.number),
    status: String(r.status),
    versionNo: Number(r.version_no),
    contractNumber: str(r.contract_number),
    lineNo: num(r.line_no),
    kind: str(r.kind),
    elevatorCode: str(r.elevator_code),
    address: str(r.address),
    description: str(r.description),
    billableDays: num(r.billable_days),
    idleDays: num(r.idle_days),
    quantity: str(r.quantity),
    unit: str(r.unit),
    unitPriceBani: big(r.unit_price_bani),
    netBani: big(r.net_bani),
    vatRateBp: num(r.vat_rate_bp),
    vatBani: big(r.vat_bani),
    totalBani: big(r.total_bani),
  }));
}
