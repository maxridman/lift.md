import { z } from "zod";

import { type ActorContext, authorize, can } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";
import { addDays, chisinauTimeOn } from "@/platform/dates";
import { isUuid } from "@/platform/ids";
import type { JsonValue } from "@/platform/json";
import { decodeCursor, encodeCursor, type Page } from "@/platform/pagination";

import {
  AUDIT_SORTS,
  type AuditRow,
  insertAuditRow,
  selectAuditActorIds,
  selectAuditLog,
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
/** Entries that hold purchase prices (ADR-106). */
const PRICE_ENTITIES: ReadonlySet<string> = new Set(["purchase_quote", "purchase_cost"]);

export async function history(
  ctx: ActorContext,
  input: z.input<typeof historyQuery>,
  db: DbExecutor,
): Promise<Page<AuditRecord>> {
  authorize(ctx, "audit.read");
  const query = historyQuery.parse(input);
  // Payroll history is for payroll readers only (ADR-061), audit.read or not.
  const types = [query.entityType, ...(query.also ?? []).map((g) => g.entityType)];
  if (types.some(isPayroll)) authorize(ctx, "payroll.read");
  if (types.some((t) => PRICE_ENTITIES.has(t))) authorize(ctx, "procurement.quote.read");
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

/**
 * The modules whose actions the Audit page can filter by: the first segment
 * of `action`. A module that starts auditing goes here and in `audit.modules`.
 */
export const AUDIT_MODULES = [
  "assistant",
  "admin",
  "backups",
  "bank",
  "billing",
  "companydir",
  "documents",
  "files",
  "currency",
  "help",
  "identity",
  "mail",
  "notifications",
  "payroll",
  "printing",
  "procurement",
  "projects",
  "register",
  "reporting",
  "roster",
  "sales",
  "secretary",
  "servicing",
  "news",
  "suggestions",
  "tasks",
  "telegram",
  "tenders",
] as const;

export type AuditModule = (typeof AUDIT_MODULES)[number];

const MODULE_SET: ReadonlySet<string> = new Set(AUDIT_MODULES);

export function isAuditModule(value: string): value is AuditModule {
  return MODULE_SET.has(value);
}

/** One entry of the whole log: no before/after values, IP or user agent. */
export type AuditListItem = Pick<
  AuditRow,
  | "id"
  | "occurredAt"
  | "actorType"
  | "actorId"
  | "onBehalfOf"
  | "action"
  | "entityType"
  | "entityId"
  | "reason"
>;

const isoDay = z.iso.date();

export const searchAuditSchema = z.object({
  actor: z.union([z.literal("system"), z.uuid()]).optional(),
  modules: z.array(z.enum(AUDIT_MODULES)).max(AUDIT_MODULES.length).optional(),
  /** Chisinau days, both included. */
  from: isoDay.optional(),
  to: isoDay.optional(),
  q: z.string().trim().max(200).optional(),
  /** Left out: newest first. `order`: see AuditSort. */
  sort: z
    .object({
      by: z.enum(AUDIT_SORTS),
      desc: z.boolean(),
      order: z.array(z.string().max(200)).max(5000).default([]),
    })
    .optional(),
  limit: z.int().min(1).max(200).default(50),
  cursor: z.string().nullish(),
});

/**
 * Administration > Audit: the whole log (plan audit-log-page), newest first
 * with a cursor by id. Sorted otherwise, the cursor is the number of rows
 * before the page (plain digits), as in the lists sorted in memory.
 * Payroll entries only for payroll readers, as in `history` (ADR-061);
 * personal mail and My Files entries only for the person who made them.
 */
export async function searchAudit(
  ctx: ActorContext,
  input: z.input<typeof searchAuditSchema>,
  db: DbExecutor,
): Promise<Page<AuditListItem>> {
  authorize(ctx, "audit.read");
  const query = searchAuditSchema.parse(input);
  const sorted = query.sort !== undefined;
  const offset = sorted && /^\d{1,9}$/.test(query.cursor ?? "") ? Number(query.cursor) : 0;
  const cursor = sorted ? null : decodeCursor(query.cursor);
  const beforeId = cursor ? Number(cursor.id) : undefined;
  const rows = await selectAuditLog(db, {
    actor: query.actor,
    modules: query.modules,
    since: query.from ? chisinauTimeOn(query.from, 0) : undefined,
    until: query.to ? chisinauTimeOn(addDays(query.to, 1), 0) : undefined,
    text: query.q || undefined,
    payroll: can(ctx, "payroll.read"),
    viewerId: ctx.kind === "user" ? ctx.userId : null,
    sort: query.sort,
    offset,
    beforeId: beforeId !== undefined && Number.isSafeInteger(beforeId) ? beforeId : undefined,
    limit: query.limit + 1,
  });
  const items: AuditListItem[] = rows.slice(0, query.limit).map((row) => ({
    id: row.id,
    occurredAt: row.occurredAt,
    actorType: row.actorType,
    actorId: row.actorId,
    onBehalfOf: row.onBehalfOf,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    reason: row.reason,
  }));
  const last = items.at(-1);
  const more = rows.length > query.limit && last !== undefined;
  const next = () =>
    sorted ? String(offset + query.limit) : encodeCursor({ k: [], id: String(last!.id) });
  const nextCursor = more ? next() : null;
  return { items, nextCursor };
}

/** The ids of everyone with an entry, for the Audit page's person filter. */
export async function auditActors(ctx: ActorContext, db: DbExecutor): Promise<string[]> {
  authorize(ctx, "audit.read");
  return selectAuditActorIds(db);
}
