import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import { type DbExecutor, likeEscape, type Tx } from "@/platform/db/transaction";

import type { RequestStatus } from "../engine/receipt";
import { purchaseRequest, purchaseRequestLine, supplier, purchaseRequestFile } from "./schema";

/** Data access for suppliers and purchase requests (M4 phase 5). */

export type SupplierRow = typeof supplier.$inferSelect;
export type RequestRow = typeof purchaseRequest.$inferSelect;
export type RequestLineRow = typeof purchaseRequestLine.$inferSelect;

/* Suppliers */

export async function insertSupplier(tx: Tx, row: typeof supplier.$inferInsert): Promise<void> {
  await tx.insert(supplier).values(row);
}

export async function selectSupplier(
  db: DbExecutor,
  id: string,
  opts: { lock?: boolean | "share" } = {},
): Promise<SupplierRow | undefined> {
  const query = db.select().from(supplier).where(eq(supplier.id, id));
  const [row] = await (opts.lock === "share"
    ? query.for("share")
    : opts.lock
      ? query.for("update")
      : query);
  return row;
}

export async function updateSupplierRow(
  tx: Tx,
  id: string,
  set: Partial<Pick<SupplierRow, "name" | "idno" | "phone" | "email" | "note" | "archivedAt">>,
  by: string,
  at: Date,
): Promise<void> {
  await tx
    .update(supplier)
    .set({ ...set, updatedBy: by, updatedAt: at, version: sql`${supplier.version} + 1` })
    .where(eq(supplier.id, id));
}

export async function selectSuppliers(
  db: DbExecutor,
  opts: { includeArchived: boolean; q?: string; limit: number },
): Promise<SupplierRow[]> {
  const where: SQL[] = [];
  if (!opts.includeArchived) where.push(isNull(supplier.archivedAt));
  if (opts.q) {
    const like = `%${likeEscape(opts.q)}%`;
    where.push(or(ilike(supplier.name, like), ilike(supplier.idno, like))!);
  }
  return db
    .select()
    .from(supplier)
    .where(where.length ? and(...where) : undefined)
    .orderBy(asc(supplier.name), asc(supplier.id))
    .limit(opts.limit);
}

/* Requests */

/** CA-0001, CA-0002, ... from a sequence (a rolled-back create leaves a gap). */
export async function nextRequestNumber(tx: Tx): Promise<string> {
  const { rows } = await tx.execute<{ n: string }>(
    sql`SELECT nextval('procurement.request_number_seq')::text AS n`,
  );
  return `CA-${rows[0]!.n.padStart(4, "0")}`;
}

export async function insertRequest(
  tx: Tx,
  row: typeof purchaseRequest.$inferInsert,
  lines: (typeof purchaseRequestLine.$inferInsert)[],
): Promise<void> {
  await tx.insert(purchaseRequest).values(row);
  await tx.insert(purchaseRequestLine).values(lines);
}

export async function selectRequest(
  db: DbExecutor,
  id: string,
  opts: { lock?: boolean } = {},
): Promise<RequestRow | undefined> {
  const query = db.select().from(purchaseRequest).where(eq(purchaseRequest.id, id));
  const [row] = await (opts.lock ? query.for("update") : query);
  return row;
}

/** The live request made from a spare part, if any. */
export async function selectLiveRequestForPart(
  db: DbExecutor,
  sparePartId: string,
): Promise<RequestRow | undefined> {
  const [row] = await db
    .select()
    .from(purchaseRequest)
    .where(
      and(
        eq(purchaseRequest.originType, "spare_part"),
        eq(purchaseRequest.originId, sparePartId),
        sql`${purchaseRequest.status} <> 'cancelled'`,
      ),
    );
  return row;
}

export async function selectLines(db: DbExecutor, requestId: string): Promise<RequestLineRow[]> {
  return db
    .select()
    .from(purchaseRequestLine)
    .where(eq(purchaseRequestLine.requestId, requestId))
    .orderBy(asc(purchaseRequestLine.position));
}

export async function selectLinesOf(
  db: DbExecutor,
  requestIds: readonly string[],
): Promise<RequestLineRow[]> {
  if (requestIds.length === 0) return [];
  return db
    .select()
    .from(purchaseRequestLine)
    .where(inArray(purchaseRequestLine.requestId, [...requestIds]))
    .orderBy(asc(purchaseRequestLine.requestId), asc(purchaseRequestLine.position));
}

export async function updateRequestRow(
  tx: Tx,
  id: string,
  set: Partial<
    Pick<
      RequestRow,
      | "status"
      | "supplierId"
      | "orderReference"
      | "orderedBy"
      | "orderedAt"
      | "expectedOn"
      | "receivedAt"
      | "cancelReason"
      | "cancelledBy"
      | "cancelledAt"
      | "assigneeId"
    >
  >,
  by: string,
  at: Date,
): Promise<void> {
  await tx
    .update(purchaseRequest)
    .set({
      ...set,
      updatedBy: by,
      updatedAt: at,
      version: sql`${purchaseRequest.version} + 1`,
    })
    .where(eq(purchaseRequest.id, id));
}

export async function setLineReceived(tx: Tx, lineId: string, received: string): Promise<void> {
  await tx
    .update(purchaseRequestLine)
    .set({ quantityReceived: received })
    .where(eq(purchaseRequestLine.id, lineId));
}

/** Set while the request is still new: how much of each item is ordered (ADR-106). */
export async function setLineOrdered(tx: Tx, lineId: string, quantity: string): Promise<void> {
  await tx
    .update(purchaseRequestLine)
    .set({ quantityOrdered: quantity })
    .where(eq(purchaseRequestLine.id, lineId));
}

export interface RequestListRow {
  request: RequestRow;
  supplierName: string | null;
  lineCount: number;
  /** The first item's name, for a short summary. */
  firstItem: string;
}

export async function selectRequests(
  db: DbExecutor,
  opts: {
    statuses?: readonly RequestStatus[];
    projectId?: string;
    elevatorId?: string;
    requestedBy?: string;
    expectedBefore?: string;
    projectsOnly?: boolean;
    limit: number;
  },
): Promise<RequestListRow[]> {
  const where: SQL[] = [];
  if (opts.statuses?.length) where.push(inArray(purchaseRequest.status, [...opts.statuses]));
  if (opts.projectId) where.push(eq(purchaseRequest.projectId, opts.projectId));
  if (opts.elevatorId) where.push(eq(purchaseRequest.elevatorId, opts.elevatorId));
  if (opts.requestedBy) where.push(eq(purchaseRequest.requestedBy, opts.requestedBy));
  if (opts.projectsOnly) where.push(isNotNull(purchaseRequest.projectId));
  if (opts.expectedBefore) where.push(lt(purchaseRequest.expectedOn, opts.expectedBefore));
  return db
    .select({
      request: purchaseRequest,
      supplierName: supplier.name,
      lineCount: sql<number>`(SELECT count(*)::int FROM ${purchaseRequestLine} l WHERE l.request_id = ${purchaseRequest.id})`,
      firstItem: sql<string>`(SELECT l.name FROM ${purchaseRequestLine} l WHERE l.request_id = ${purchaseRequest.id} ORDER BY l.position LIMIT 1)`,
    })
    .from(purchaseRequest)
    .leftJoin(supplier, eq(supplier.id, purchaseRequest.supplierId))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(purchaseRequest.createdAt), desc(purchaseRequest.id))
    .limit(opts.limit);
}

/* Files that show what to buy (CRM revision 1, remark 2) */

export async function insertRequestFiles(
  tx: Tx,
  requestId: string,
  fileIds: readonly string[],
): Promise<void> {
  if (fileIds.length === 0) return;
  await tx
    .insert(purchaseRequestFile)
    .values(fileIds.map((fileId, position) => ({ requestId, fileId, position })));
}

export async function selectRequestFileIds(db: DbExecutor, requestId: string): Promise<string[]> {
  const rows = await db
    .select({ fileId: purchaseRequestFile.fileId })
    .from(purchaseRequestFile)
    .where(eq(purchaseRequestFile.requestId, requestId))
    .orderBy(purchaseRequestFile.position);
  return rows.map((r) => r.fileId);
}
