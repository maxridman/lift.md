import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { type ClientPurpose, clientMessage, clientTemplate } from "./schema";

/** Client message templates and the log of messages to clients (ADR-086). */
export type ClientTemplateRow = typeof clientTemplate.$inferSelect;
export type ClientMessageRow = typeof clientMessage.$inferSelect;

export async function selectClientTemplates(
  db: DbExecutor,
  f: { purpose?: ClientPurpose; activeOnly?: boolean } = {},
): Promise<ClientTemplateRow[]> {
  const where = [
    ...(f.purpose ? [eq(clientTemplate.purpose, f.purpose)] : []),
    ...(f.activeOnly ? [isNull(clientTemplate.archivedAt)] : []),
  ];
  return db
    .select()
    .from(clientTemplate)
    .where(where.length ? and(...where) : undefined)
    .orderBy(asc(sql`lower(${clientTemplate.name})`), asc(clientTemplate.id));
}

export async function selectClientTemplate(
  db: DbExecutor,
  id: string,
  opts: { lock?: boolean } = {},
): Promise<ClientTemplateRow | null> {
  const query = db.select().from(clientTemplate).where(eq(clientTemplate.id, id));
  const [row] = await (opts.lock ? query.for("update") : query);
  return row ?? null;
}

export async function insertClientTemplate(
  db: DbExecutor,
  row: typeof clientTemplate.$inferInsert,
): Promise<void> {
  await db.insert(clientTemplate).values(row);
}

export async function updateClientTemplateRow(
  db: DbExecutor,
  id: string,
  set: Partial<typeof clientTemplate.$inferInsert>,
): Promise<void> {
  await db
    .update(clientTemplate)
    .set({ ...set, version: sql`${clientTemplate.version} + 1` })
    .where(eq(clientTemplate.id, id));
}

export async function insertClientMessage(
  db: DbExecutor,
  row: typeof clientMessage.$inferInsert,
): Promise<void> {
  await db.insert(clientMessage).values(row);
}

/** A client's messages, newest first. */
export async function selectClientMessages(
  db: DbExecutor,
  clientId: string,
  limit: number,
): Promise<ClientMessageRow[]> {
  return db
    .select()
    .from(clientMessage)
    .where(eq(clientMessage.clientId, clientId))
    .orderBy(desc(clientMessage.createdAt), desc(clientMessage.id))
    .limit(limit);
}

/** The messages about these things (a milestone, a project), any status, newest first. */
export async function selectMessagesAbout(
  db: DbExecutor,
  relatedType: string,
  relatedIds: readonly string[],
): Promise<ClientMessageRow[]> {
  if (relatedIds.length === 0) return [];
  return db
    .select()
    .from(clientMessage)
    .where(
      and(
        eq(clientMessage.relatedType, relatedType),
        inArray(clientMessage.relatedId, [...relatedIds]),
      ),
    )
    .orderBy(desc(clientMessage.createdAt), desc(clientMessage.id));
}

/**
 * The newest log row about one thing for one client and purpose, after
 * taking a transaction lock on that key: two sends (or two "Not now") for
 * the same thing run one after the other, so the second sees the first.
 */
export async function lockLatestAbout(
  db: DbExecutor,
  key: {
    clientId: string;
    purpose: ClientPurpose;
    relatedType: string;
    relatedId: string;
    relatedKey: string | null;
  },
): Promise<ClientMessageRow | null> {
  const lockKey = [
    key.clientId,
    key.purpose,
    key.relatedType,
    key.relatedId,
    key.relatedKey ?? "",
  ].join("|");
  await db.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`);
  const [row] = await db
    .select()
    .from(clientMessage)
    .where(
      and(
        eq(clientMessage.clientId, key.clientId),
        eq(clientMessage.purpose, key.purpose),
        eq(clientMessage.relatedType, key.relatedType),
        eq(clientMessage.relatedId, key.relatedId),
        key.relatedKey === null
          ? isNull(clientMessage.relatedKey)
          : eq(clientMessage.relatedKey, key.relatedKey),
      ),
    )
    .orderBy(desc(clientMessage.createdAt), desc(clientMessage.id))
    .limit(1);
  return row ?? null;
}
