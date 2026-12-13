import { and, desc, eq, inArray, lt, or } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { auditLog } from "./schema";

export type AuditRow = typeof auditLog.$inferSelect;
export type NewAuditRow = typeof auditLog.$inferInsert;

export async function insertAuditRow(tx: DbExecutor, row: NewAuditRow): Promise<void> {
  await tx.insert(auditLog).values(row);
}

/**
 * Newest first; `beforeId` continues after the last row of the previous page.
 * `also` adds related entities (a contract's units) to the same feed.
 */
export async function selectEntityHistory(
  db: DbExecutor,
  query: {
    entityType: string;
    entityId: string;
    also?: readonly { entityType: string; entityIds: readonly string[] }[];
    beforeId?: number;
    limit: number;
  },
): Promise<AuditRow[]> {
  const own = and(eq(auditLog.entityType, query.entityType), eq(auditLog.entityId, query.entityId));
  const related = (query.also ?? [])
    .filter((group) => group.entityIds.length > 0)
    .map((group) =>
      and(
        eq(auditLog.entityType, group.entityType),
        inArray(auditLog.entityId, [...group.entityIds]),
      ),
    );
  const conditions = [related.length > 0 ? or(own, ...related)! : own!];
  if (query.beforeId !== undefined) conditions.push(lt(auditLog.id, query.beforeId));
  return db
    .select()
    .from(auditLog)
    .where(and(...conditions))
    .orderBy(desc(auditLog.id))
    .limit(query.limit);
}

/** The time of the latest `action` on one entity (uses audit_entity_idx). */
export async function selectLastActionAt(
  db: DbExecutor,
  entityType: string,
  entityId: string,
  action: string,
): Promise<Date | null> {
  const [row] = await db
    .select({ at: auditLog.occurredAt })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.entityType, entityType),
        eq(auditLog.entityId, entityId),
        eq(auditLog.action, action),
      ),
    )
    .orderBy(desc(auditLog.occurredAt))
    .limit(1);
  return row?.at ?? null;
}
