import { and, eq, inArray, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import type { LinkEntityType, MatchKind, ThreadStatus } from "../engine/model";
import { thread, threadClient, threadLink } from "./schema";
import type { ThreadRow } from "./threads";

/** The shared-inbox queue: who has a conversation, and what it became (service/queue.ts). */

export async function lockThread(db: DbExecutor, id: string): Promise<ThreadRow | null> {
  const [row] = await db.select().from(thread).where(eq(thread.id, id)).for("update");
  return row ?? null;
}

export async function setQueueState(
  db: DbExecutor,
  id: string,
  set: { status: ThreadStatus; assigneeId: string | null },
): Promise<void> {
  await db
    .update(thread)
    .set({ ...set, version: sql`${thread.version} + 1` })
    .where(eq(thread.id, id));
}

/** Gives back what a former member had: their open conversations wait for everyone again. */
export async function releaseThreads(
  db: DbExecutor,
  mailboxId: string,
  userId: string,
): Promise<number> {
  const rows = await db
    .update(thread)
    .set({
      assigneeId: null,
      status: sql`CASE WHEN ${thread.status} = 'assigned' THEN 'open' ELSE ${thread.status} END`,
      version: sql`${thread.version} + 1`,
    })
    .where(and(eq(thread.mailboxId, mailboxId), eq(thread.assigneeId, userId)))
    .returning({ id: thread.id });
  return rows.length;
}

/** Conversations waiting for someone (open, not in the trash) in each shared inbox. */
export async function selectOpenCounts(
  db: DbExecutor,
  mailboxIds: readonly string[],
): Promise<Map<string, number>> {
  if (mailboxIds.length === 0) return new Map();
  const rows = await db
    .select({ mailboxId: thread.mailboxId, n: sql<number>`count(*)::int` })
    .from(thread)
    .where(
      and(
        inArray(thread.mailboxId, [...mailboxIds]),
        eq(thread.status, "open"),
        sql`EXISTS (SELECT 1 FROM mail.message m WHERE m.thread_id = ${thread.id} AND NOT m.trashed)`,
      ),
    )
    .groupBy(thread.mailboxId);
  return new Map(rows.map((r) => [r.mailboxId, r.n]));
}

export async function selectThreadClient(
  db: DbExecutor,
  threadId: string,
  clientId: string,
): Promise<MatchKind | null> {
  const [row] = await db
    .select({ match: threadClient.match })
    .from(threadClient)
    .where(and(eq(threadClient.threadId, threadId), eq(threadClient.clientId, clientId)));
  return (row?.match as MatchKind | undefined) ?? null;
}

/** Links a client by hand, in place of a domain guess (rows are never updated, only replaced). */
export async function insertManualClient(
  db: DbExecutor,
  threadId: string,
  clientId: string,
): Promise<void> {
  await db
    .delete(threadClient)
    .where(and(eq(threadClient.threadId, threadId), eq(threadClient.clientId, clientId)));
  await db.insert(threadClient).values({ threadId, clientId, match: "manual" });
}

/** Takes off a guessed or hand-made link and remembers it; an exact address match stays. */
export async function removeThreadClient(
  db: DbExecutor,
  threadId: string,
  clientId: string,
): Promise<boolean> {
  const rows = await db
    .delete(threadClient)
    .where(
      and(
        eq(threadClient.threadId, threadId),
        eq(threadClient.clientId, clientId),
        inArray(threadClient.match, ["domain", "manual"]),
      ),
    )
    .returning({ clientId: threadClient.clientId });
  if (rows.length === 0) return false;
  await db.insert(threadClient).values({ threadId, clientId, match: "removed" });
  return true;
}

export async function insertThreadLink(
  db: DbExecutor,
  row: { threadId: string; entityType: LinkEntityType; entityId: string; createdBy: string },
): Promise<void> {
  await db.insert(threadLink).values(row);
}

export async function selectThreadLinks(db: DbExecutor, threadId: string) {
  return db
    .select({ entityType: threadLink.entityType, entityId: threadLink.entityId })
    .from(threadLink)
    .where(eq(threadLink.threadId, threadId))
    .orderBy(threadLink.createdAt, threadLink.entityId);
}

/** The conversations these items were made from, in the given mailboxes only. */
export async function selectItemThreads(
  db: DbExecutor,
  input: {
    entityType: LinkEntityType;
    entityIds: readonly string[];
    mailboxIds: readonly string[];
  },
): Promise<{ entityId: string; threadId: string; subject: string }[]> {
  if (input.entityIds.length === 0 || input.mailboxIds.length === 0) return [];
  return db
    .select({ entityId: threadLink.entityId, threadId: thread.id, subject: thread.subject })
    .from(threadLink)
    .innerJoin(thread, eq(thread.id, threadLink.threadId))
    .where(
      and(
        eq(threadLink.entityType, input.entityType),
        inArray(threadLink.entityId, [...input.entityIds]),
        inArray(thread.mailboxId, [...input.mailboxIds]),
      ),
    );
}
