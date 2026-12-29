import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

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

/** The filters of Administration > Audit, already validated by the service. */
export interface AuditLogFilter {
  /** A user's id, or "system" for entries with no person (worker, CLI). */
  actor?: string;
  /** First segments of `action` (`billing`, `backups`). */
  modules?: readonly string[];
  /** Half-open time window [since, until). */
  since?: Date;
  until?: Date;
  /** Matched literally (wildcards escaped) against the entity id and the reason. */
  text?: string;
  /** False leaves out payroll entities and actions (ADR-061). */
  payroll: boolean;
  /** The viewer: private mail and My Files entries show only to the person who made them. */
  viewerId: string | null;
  beforeId?: number;
  /** Any other order than newest first; its pages count rows (`offset`). */
  sort?: AuditSort;
  offset?: number;
  limit: number;
}

export const AUDIT_SORTS = ["at", "who", "action", "entity", "reason"] as const;

export interface AuditSort {
  by: (typeof AUDIT_SORTS)[number];
  desc: boolean;
  /**
   * The values in the order the reader sees them: people's ids by name, action
   * and entity codes (dots as underscores) by label. What isn't listed goes last.
   */
  order: readonly string[];
}

/** The rows of the sort; equal ones are newest first, empty ones last either way. */
function auditOrder({ by, desc: down, order }: AuditSort): SQL[] {
  if (by === "at") return [down ? desc(auditLog.id) : asc(auditLog.id)];
  // An object is looked up by key, so a long log isn't compared with every label.
  const places = JSON.stringify(Object.fromEntries(order.map((value, i) => [value, i])));
  const place = (value: SQL | typeof auditLog.actorId) =>
    sql`(${places}::jsonb ->> ${value}::text)::int`;
  const code = (column: typeof auditLog.action | typeof auditLog.entityType) => [
    place(sql`replace(${column}, '.', '_')`),
    sql`${column}`,
  ];
  const keys = {
    who: () => [
      place(auditLog.actorId),
      sql`${auditLog.actorType}`,
      place(sql`${auditLog.onBehalfOf}`),
    ],
    action: () => code(auditLog.action),
    entity: () => [...code(auditLog.entityType), sql`${auditLog.entityId}`],
    reason: () => [sql`lower(nullif(${auditLog.reason}, ''))`],
  }[by]();
  return [
    ...keys.map((k) => (down ? sql`${k} DESC NULLS LAST` : sql`${k} ASC NULLS LAST`)),
    desc(auditLog.id),
  ];
}

const likeLiteral = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** Newest first by id, so a cursor is the last id of the previous page; or by `sort`. */
export async function selectAuditLog(db: DbExecutor, f: AuditLogFilter): Promise<AuditRow[]> {
  const conditions: SQL[] = [];
  if (f.actor === "system") conditions.push(isNull(auditLog.actorId));
  else if (f.actor) conditions.push(eq(auditLog.actorId, f.actor));
  if (f.modules?.length) {
    conditions.push(or(...f.modules.map((m) => sql`${auditLog.action} LIKE ${`${m}.%`}`))!);
  }
  if (f.since) conditions.push(gte(auditLog.occurredAt, f.since));
  if (f.until) conditions.push(lt(auditLog.occurredAt, f.until));
  if (f.text) {
    const pattern = likeLiteral(f.text);
    conditions.push(
      or(sql`${auditLog.entityId} ILIKE ${pattern}`, sql`${auditLog.reason} ILIKE ${pattern}`)!,
    );
  }
  if (!f.payroll) {
    conditions.push(
      sql`NOT (${auditLog.entityType} ~ '^payroll(_|$)' OR ${auditLog.action} LIKE 'payroll.%')`,
    );
  }
  // Personal mailboxes and My Files are owner-only (ADR-065, ADR-070), so their
  // entries are too; shared-inbox membership (`mail.inbox.*`) stays visible.
  const privateEntry = sql`(${auditLog.action} LIKE 'mail.mailbox.%' OR ${auditLog.action} LIKE 'mail.thread.%' OR ${auditLog.action} LIKE 'mail.message.%' OR ${auditLog.action} LIKE 'files.%' OR ${auditLog.entityType} = 'mail_thread')`;
  conditions.push(
    f.viewerId
      ? sql`(NOT ${privateEntry} OR ${auditLog.actorId} = ${f.viewerId})`
      : sql`NOT ${privateEntry}`,
  );
  if (f.beforeId !== undefined) conditions.push(lt(auditLog.id, f.beforeId));
  return db
    .select()
    .from(auditLog)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(...(f.sort ? auditOrder(f.sort) : [desc(auditLog.id)]))
    .limit(f.limit)
    .offset(f.offset ?? 0);
}

/**
 * Everyone who has an entry, for the person filter. A full read of
 * audit_actor_idx (no skip scan in Postgres 17): fine for a log of this size,
 * see docs/DATABASE.md section 6.
 */
export async function selectAuditActorIds(db: DbExecutor): Promise<string[]> {
  const rows = await db
    .selectDistinct({ id: auditLog.actorId })
    .from(auditLog)
    .where(isNotNull(auditLog.actorId));
  return rows.map((r) => r.id).filter((id): id is string => id !== null);
}
