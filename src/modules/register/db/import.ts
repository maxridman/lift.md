import { and, asc, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import {
  building,
  client,
  contract,
  contractUnit,
  elevator,
  feeVersion,
  importBatch,
  importRow,
} from "./schema";

/**
 * Data access for register imports (service/import*.ts): the batch and row
 * tables, and the bulk lookups the planner needs so a 600-elevator file
 * takes a handful of queries, not thousands.
 */
export type ImportBatchRow = typeof importBatch.$inferSelect;

export async function insertBatch(db: DbExecutor, row: typeof importBatch.$inferInsert) {
  await db.insert(importBatch).values(row);
}

export async function selectBatch(db: DbExecutor, id: string, lock = false) {
  const query = db.select().from(importBatch).where(eq(importBatch.id, id)).limit(1);
  const [row] = lock ? await query.for("update") : await query;
  return row;
}

export async function updateBatch(
  db: DbExecutor,
  id: string,
  set: Partial<typeof importBatch.$inferInsert>,
) {
  await db.update(importBatch).set(set).where(eq(importBatch.id, id));
}

/** Moves a batch from one status to another; false when it was not in `from`. */
export async function transitionBatch(
  db: DbExecutor,
  id: string,
  from: string,
  set: Partial<typeof importBatch.$inferInsert> & { status: string },
): Promise<boolean> {
  const rows = await db
    .update(importBatch)
    .set(set)
    .where(and(eq(importBatch.id, id), eq(importBatch.status, from)))
    .returning({ id: importBatch.id });
  return rows.length > 0;
}

export async function selectBatchPage(db: DbExecutor, limit: number) {
  return db.select().from(importBatch).orderBy(desc(importBatch.createdAt)).limit(limit);
}

/** Replaces a batch's rows, in chunks to stay under the bind-parameter limit. */
export async function replaceRows(
  db: DbExecutor,
  batchId: string,
  rows: (typeof importRow.$inferInsert)[],
) {
  await db.delete(importRow).where(eq(importRow.batchId, batchId));
  for (let i = 0; i < rows.length; i += 500) {
    await db.insert(importRow).values(rows.slice(i, i + 500));
  }
}

export async function selectRows(db: DbExecutor, batchId: string) {
  return db
    .select()
    .from(importRow)
    .where(eq(importRow.batchId, batchId))
    .orderBy(asc(importRow.sheet), asc(importRow.rowNo));
}

const SHEET_RANK = sql<number>`array_position(
  ARRAY['clients','buildings','elevators','contracts','units'], ${importRow.sheet})`;

export const IMPORT_ROW_SORTS = ["sheet", "row", "key", "outcome", "problems"] as const;

export interface ImportRowSort {
  by: (typeof IMPORT_ROW_SORTS)[number];
  desc: boolean;
}

/** Equal rows stay in the file's order; empty values are last either way. */
function importRowOrder({ by, desc: down }: ImportRowSort) {
  const keys = {
    sheet: [SHEET_RANK],
    row: [sql`${importRow.rowNo}`],
    key: [sql`lower(${importRow.externalRef})`],
    outcome: [
      sql`array_position(ARRAY['error','warning','create','update','unchanged'], ${importRow.outcome})`,
    ],
    problems: [sql`${importRow.errors} -> 0 ->> 'field'`, sql`${importRow.errors} -> 0 ->> 'code'`],
  }[by];
  return [
    ...keys.map((k) => (down ? sql`${k} DESC NULLS LAST` : sql`${k} ASC NULLS LAST`)),
    SHEET_RANK,
    asc(importRow.rowNo),
  ];
}

/**
 * A page of a batch's rows, sheets in template order with a keyset cursor, or
 * by `sort` with an offset; `onlyErrors` for the error list.
 */
export async function selectRowPage(
  db: DbExecutor,
  batchId: string,
  options: {
    onlyErrors: boolean;
    after: { rank: number; rowNo: number } | null;
    sort?: ImportRowSort;
    offset?: number;
    limit: number;
  },
) {
  const conditions = [eq(importRow.batchId, batchId)];
  if (options.onlyErrors) conditions.push(eq(importRow.outcome, "error"));
  if (options.after) {
    const { rank, rowNo } = options.after;
    conditions.push(
      or(gt(SHEET_RANK, rank), and(eq(SHEET_RANK, rank), gt(importRow.rowNo, rowNo)))!,
    );
  }
  return db
    .select({
      sheet: importRow.sheet,
      rank: SHEET_RANK,
      rowNo: importRow.rowNo,
      externalRef: importRow.externalRef,
      outcome: importRow.outcome,
      errors: importRow.errors,
    })
    .from(importRow)
    .where(and(...conditions))
    .orderBy(...(options.sort ? importRowOrder(options.sort) : [SHEET_RANK, asc(importRow.rowNo)]))
    .limit(options.limit)
    .offset(options.offset ?? 0);
}

/** Serializes commits: two imports never plan and write at the same time. */
export async function lockImports(db: DbExecutor) {
  await db.execute(sql`SELECT pg_advisory_xact_lock(hashtext('register.import'))`);
}

export async function clientsByRefs(db: DbExecutor, refs: string[]) {
  if (!refs.length) return [];
  return db.select().from(client).where(inArray(client.externalRef, refs));
}

export async function clientsByIdno(db: DbExecutor, idnos: string[]) {
  if (!idnos.length) return [];
  return db
    .select({ id: client.id, idno: client.idno })
    .from(client)
    .where(inArray(client.idno, idnos));
}

export async function buildingsByRefs(db: DbExecutor, refs: string[]) {
  if (!refs.length) return [];
  return db.select().from(building).where(inArray(building.externalRef, refs));
}

export async function elevatorsByRefs(db: DbExecutor, refs: string[]) {
  if (!refs.length) return [];
  return db.select().from(elevator).where(inArray(elevator.externalRef, refs));
}

export async function contractsByNumbers(db: DbExecutor, numbers: string[]) {
  if (!numbers.length) return [];
  return db.select().from(contract).where(inArray(contract.number, numbers));
}

/** Live (not cancelled) units of these elevators, in any contract. */
export async function unitsOfElevators(db: DbExecutor, elevatorIds: string[]) {
  if (!elevatorIds.length) return [];
  return db
    .select({
      id: contractUnit.id,
      contractId: contractUnit.contractId,
      elevatorId: contractUnit.elevatorId,
      coverage: contractUnit.coverage,
    })
    .from(contractUnit)
    .where(and(inArray(contractUnit.elevatorId, elevatorIds), isNull(contractUnit.cancelledAt)));
}

/** Every fee period of these units. */
export async function feesOfUnits(db: DbExecutor, unitIds: string[]) {
  if (!unitIds.length) return [];
  return db
    .select({
      contractUnitId: feeVersion.contractUnitId,
      effective: feeVersion.effective,
      monthlyFeeBani: feeVersion.monthlyFeeBani,
    })
    .from(feeVersion)
    .where(inArray(feeVersion.contractUnitId, unitIds));
}
