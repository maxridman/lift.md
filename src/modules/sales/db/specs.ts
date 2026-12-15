import { asc, desc, eq, inArray, sql } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import { elevatorSpec, salesFile, vendorSpecRequest } from "./schema";

/** Data access for sales files, earlier vendor requests (M6 phase 2) and the client's elevator specification. */

export type SpecRequestRow = typeof vendorSpecRequest.$inferSelect;
export type SalesFileRow = typeof salesFile.$inferSelect;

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

/* The client's elevator specification (CRM revision 2). */

export type ElevatorSpecRow = typeof elevatorSpec.$inferSelect;

export async function insertElevatorSpec(tx: Tx, row: typeof elevatorSpec.$inferInsert) {
  await tx.insert(elevatorSpec).values(row);
}

export async function selectElevatorSpec(
  db: DbExecutor,
  id: string,
  opts: { lock?: boolean } = {},
): Promise<ElevatorSpecRow | undefined> {
  const query = db.select().from(elevatorSpec).where(eq(elevatorSpec.id, id));
  const [row] = await (opts.lock ? query.for("update") : query);
  return row;
}

export async function selectElevatorSpecs(
  db: DbExecutor,
  opportunityId: string,
): Promise<ElevatorSpecRow[]> {
  return db
    .select()
    .from(elevatorSpec)
    .where(eq(elevatorSpec.opportunityId, opportunityId))
    .orderBy(asc(elevatorSpec.createdAt), asc(elevatorSpec.id));
}

export async function updateElevatorSpecRow(
  tx: Tx,
  id: string,
  set: Partial<Omit<ElevatorSpecRow, "id" | "opportunityId" | "createdBy" | "createdAt">>,
) {
  await tx
    .update(elevatorSpec)
    .set({ ...set, version: sql`${elevatorSpec.version} + 1` })
    .where(eq(elevatorSpec.id, id));
}

export async function deleteElevatorSpec(tx: Tx, id: string) {
  await tx.delete(elevatorSpec).where(eq(elevatorSpec.id, id));
}

/** How many specification blocks an opportunity has (entering Offer needs one). */
export async function countElevatorSpecs(db: DbExecutor, opportunityId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(elevatorSpec)
    .where(eq(elevatorSpec.opportunityId, opportunityId));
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
