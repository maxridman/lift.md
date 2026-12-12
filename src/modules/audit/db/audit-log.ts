import { and, desc, eq, lt } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { auditLog } from "./schema";

export type AuditRow = typeof auditLog.$inferSelect;
export type NewAuditRow = typeof auditLog.$inferInsert;

export async function insertAuditRow(tx: DbExecutor, row: NewAuditRow): Promise<void> {
  await tx.insert(auditLog).values(row);
}

/** Newest first; `beforeId` continues after the last row of the previous page. */
export async function selectEntityHistory(
  db: DbExecutor,
  query: { entityType: string; entityId: string; beforeId?: number; limit: number },
): Promise<AuditRow[]> {
  const conditions = [
    eq(auditLog.entityType, query.entityType),
    eq(auditLog.entityId, query.entityId),
  ];
  if (query.beforeId !== undefined) conditions.push(lt(auditLog.id, query.beforeId));
  return db
    .select()
    .from(auditLog)
    .where(and(...conditions))
    .orderBy(desc(auditLog.id))
    .limit(query.limit);
}
