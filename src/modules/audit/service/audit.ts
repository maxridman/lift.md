import { z } from "zod";

import { type ActorContext, authorize } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";
import { isUuid } from "@/platform/ids";
import type { JsonValue } from "@/platform/json";
import { decodeCursor, encodeCursor, type Page } from "@/platform/pagination";

import {
  type AuditRow,
  insertAuditRow,
  selectEntityHistory,
  selectLastActionAt,
} from "../db/audit-log";

/**
 * The audit trail (docs/SECURITY.md section 6). Every business mutation calls
 * recordAudit with its own transaction, after its own `authorize`. recordAudit
 * is the one exported function that doesn't authorize: it is the write half
 * of other services' checks, not a capability of its own. before/after never
 * hold personal data from contacts or staff tables; for those, callers pass
 * the changed field names only.
 */
export interface AuditEntry {
  /** Permission-style verb: `register.client.write`, `identity.user.deactivate`. */
  action: string;
  entityType: string;
  entityId: string;
  before?: JsonValue;
  after?: JsonValue;
  reason?: string;
}

const entrySchema = z.object({
  action: z.string().regex(/^[a-z_]+(\.[a-z0-9_]+)+$/),
  entityType: z.string().regex(/^[a-z_]+$/),
  entityId: z.string().min(1).max(200),
  reason: z.string().max(2000).optional(),
});

export async function recordAudit(
  tx: DbExecutor,
  ctx: ActorContext,
  entry: AuditEntry,
): Promise<void> {
  entrySchema.parse(entry);
  const user = ctx.kind === "user" ? ctx : null;
  const system = ctx.kind === "system" ? ctx : null;
  await insertAuditRow(tx, {
    actorType: ctx.kind,
    actorId: user?.userId ?? null,
    actorLabel: user ? `user:${user.userId}` : (system?.name ?? "unknown"),
    onBehalfOf: system?.onBehalfOf ?? null,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    before: entry.before ?? null,
    after: entry.after ?? null,
    reason: entry.reason ?? null,
    requestId: isUuid(ctx.requestId) ? ctx.requestId : null,
    ip: user?.ip ?? null,
    userAgent: user?.userAgent ?? null,
  });
}

export type AuditRecord = Pick<
  AuditRow,
  | "id"
  | "occurredAt"
  | "actorType"
  | "actorId"
  | "actorLabel"
  | "onBehalfOf"
  | "action"
  | "before"
  | "after"
  | "reason"
  | "requestId"
>;

const historyQuery = z.object({
  entityType: z.string().regex(/^[a-z_]+$/),
  entityId: z.string().min(1),
  /** Related entities shown in the same feed, e.g. a contract's units. */
  also: z
    .array(
      z.object({
        entityType: z.string().regex(/^[a-z_]+$/),
        entityIds: z.array(z.string().min(1).max(64)).max(500),
      }),
    )
    .max(4)
    .optional(),
  limit: z.int().min(1).max(100).default(50),
  cursor: z.string().nullish(),
});

const isPayroll = (entityType: string) => /^payroll(_|$)/.test(entityType);

export async function history(
  ctx: ActorContext,
  input: z.input<typeof historyQuery>,
  db: DbExecutor,
): Promise<Page<AuditRecord>> {
  authorize(ctx, "audit.read");
  const query = historyQuery.parse(input);
  // Payroll history is for payroll readers only (ADR-061), audit.read or not.
  if ([query.entityType, ...(query.also ?? []).map((g) => g.entityType)].some(isPayroll)) {
    authorize(ctx, "payroll.read");
  }
  const cursor = decodeCursor(query.cursor);
  const beforeId = cursor ? Number(cursor.id) : undefined;
  const rows = await selectEntityHistory(db, {
    entityType: query.entityType,
    entityId: query.entityId,
    also: query.also,
    beforeId: beforeId !== undefined && Number.isSafeInteger(beforeId) ? beforeId : undefined,
    limit: query.limit + 1,
  });
  const items: AuditRecord[] = rows.slice(0, query.limit).map((row) => ({
    id: row.id,
    occurredAt: row.occurredAt,
    actorType: row.actorType,
    actorId: row.actorId,
    actorLabel: row.actorLabel,
    onBehalfOf: row.onBehalfOf,
    action: row.action,
    before: row.before,
    after: row.after,
    reason: row.reason,
    requestId: row.requestId,
  }));
  const last = items.at(-1);
  const nextCursor =
    rows.length > query.limit && last ? encodeCursor({ k: [], id: String(last.id) }) : null;
  return { items, nextCursor };
}

/**
 * When `action` was last recorded on one entity, for a caller's own
 * cool-down (for example "Refresh now"). Like recordAudit it doesn't
 * authorize: the caller has already, and it returns a time only.
 */
export async function lastActionAt(
  tx: DbExecutor,
  entry: Pick<AuditEntry, "action" | "entityType" | "entityId">,
): Promise<Date | null> {
  entrySchema.pick({ action: true, entityType: true, entityId: true }).parse(entry);
  return selectLastActionAt(tx, entry.entityType, entry.entityId, entry.action);
}
