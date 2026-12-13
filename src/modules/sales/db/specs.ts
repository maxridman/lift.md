import { asc, desc, eq, inArray, sql } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import { salesFile, vendorSpecRequest } from "./schema";

/** Data access for vendor specification requests and sales files (M6 phase 2). */

export type SpecRequestRow = typeof vendorSpecRequest.$inferSelect;
export type SalesFileRow = typeof salesFile.$inferSelect;

export async function insertSpecRequest(tx: Tx, row: typeof vendorSpecRequest.$inferInsert) {
  await tx.insert(vendorSpecRequest).values(row);
}

export async function selectSpecRequest(
  db: DbExecutor,
  id: string,
  opts: { lock?: boolean } = {},
): Promise<SpecRequestRow | undefined> {
  const query = db.select().from(vendorSpecRequest).where(eq(vendorSpecRequest.id, id));
  const [row] = await (opts.lock ? query.for("update") : query);
  return row;
}

export async function updateSpecRequestRow(
  tx: Tx,
  id: string,
  set: Partial<
    Pick<
      SpecRequestRow,
      "status" | "receivedBy" | "receivedAt" | "cancelledBy" | "cancelledAt" | "cancelReason"
    >
  >,
) {
  await tx.update(vendorSpecRequest).set(set).where(eq(vendorSpecRequest.id, id));
}

export async function selectSpecRequests(
  db: DbExecutor,
  opportunityId: string,
): Promise<SpecRequestRow[]> {
  return db
    .select()
    .from(vendorSpecRequest)
    .where(eq(vendorSpecRequest.opportunityId, opportunityId))
    .orderBy(desc(vendorSpecRequest.requestedAt), asc(vendorSpecRequest.id));
}

/** How many specifications of an opportunity were received (offers need one, phase 4). */
export async function countReceivedSpecs(db: DbExecutor, opportunityId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(vendorSpecRequest)
    .where(
      sql`${vendorSpecRequest.opportunityId} = ${opportunityId} AND ${vendorSpecRequest.status} = 'received'`,
    );
  return row?.n ?? 0;
}

export async function insertSalesFiles(tx: Tx, rows: (typeof salesFile.$inferInsert)[]) {
  if (rows.length) await tx.insert(salesFile).values(rows);
}

export async function selectSalesFiles(
  db: DbExecutor,
  opportunityId: string,
): Promise<SalesFileRow[]> {
  return db
    .select()
    .from(salesFile)
    .where(eq(salesFile.opportunityId, opportunityId))
    .orderBy(asc(salesFile.createdAt), asc(salesFile.fileId));
}

/** Which of these files already belong to an opportunity (a file has one owner). */
export async function selectAttachedFileIds(
  db: DbExecutor,
  fileIds: readonly string[],
): Promise<string[]> {
  if (fileIds.length === 0) return [];
  const rows = await db
    .select({ fileId: salesFile.fileId })
    .from(salesFile)
    .where(inArray(salesFile.fileId, [...fileIds]));
  return rows.map((r) => r.fileId);
}
