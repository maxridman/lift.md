import { and, eq, inArray, sql } from "drizzle-orm";

import type { Db, DbExecutor } from "@/platform/db/transaction";

import type { ThreadStatus } from "../engine/model";
import {
  attachment,
  mailbox,
  message,
  participant,
  publicDomain,
  thread,
  threadClient,
} from "./schema";

/**
 * Data access for the Gmail sync (service/sync.ts). Mail tables only. Imported
 * rows are a copy of Gmail: messages only gain, change flags or go away.
 */

export async function selectActiveMailboxIds(db: DbExecutor): Promise<string[]> {
  const rows = await db
    .select({ id: mailbox.id })
    .from(mailbox)
    .where(eq(mailbox.status, "active"));
  return rows.map((r) => r.id);
}

export async function selectPublicDomains(db: DbExecutor): Promise<Set<string>> {
  const rows = await db.select({ domain: publicDomain.domain }).from(publicDomain);
  return new Set(rows.map((r) => r.domain.toLowerCase()));
}

/** Which of these Gmail message ids the mailbox already holds. */
export async function selectKnownGmailIds(
  db: DbExecutor,
  mailboxId: string,
  gmailIds: readonly string[],
): Promise<Set<string>> {
  if (gmailIds.length === 0) return new Set();
  const rows = await db
    .select({ gmailId: message.gmailId })
    .from(message)
    .where(and(eq(message.mailboxId, mailboxId), inArray(message.gmailId, [...gmailIds])));
  return new Set(rows.map((r) => r.gmailId));
}

/**
 * The thread for a Gmail thread id, created on first sight (a shared inbox's
 * thread starts in the `status` given). Its last-message time only moves forward, and an
 * empty subject is filled by the first message that has one.
 */
export async function upsertThread(
  db: DbExecutor,
  row: {
    id: string;
    mailboxId: string;
    gmailThreadId: string;
    subject: string;
    lastMessageAt: Date;
    /** The queue state a new thread starts in; null in a personal mailbox. */
    status: ThreadStatus | null;
  },
): Promise<string> {
  const [t] = await db
    .insert(thread)
    .values({
      id: row.id,
      mailboxId: row.mailboxId,
      gmailThreadId: row.gmailThreadId,
      subject: row.subject,
      lastMessageAt: row.lastMessageAt,
      status: row.status,
    })
    .onConflictDoUpdate({
      target: [thread.mailboxId, thread.gmailThreadId],
      set: {
        lastMessageAt: sql`GREATEST(${thread.lastMessageAt}, excluded.last_message_at)`,
        subject: sql`CASE WHEN ${thread.subject} = '' THEN excluded.subject ELSE ${thread.subject} END`,
      },
    })
    .returning({ id: thread.id });
  return t!.id;
}

/**
 * New mail brings a closed conversation of a shared inbox back to its queue:
 * to whoever had it, else to everyone. The version always moves on, so a page
 * opened before this message can't close it unseen.
 */
export async function reopenThread(
  db: DbExecutor,
  id: string,
): Promise<{ assigneeId: string | null; reopened: boolean }> {
  const before = db
    .select({ id: thread.id, status: thread.status })
    .from(thread)
    .where(eq(thread.id, id))
    .for("update")
    .as("before");
  const [row] = await db
    .update(thread)
    .set({
      status: sql`CASE WHEN ${thread.assigneeId} IS NULL THEN 'open' ELSE 'assigned' END`,
      version: sql`${thread.version} + 1`,
    })
    .from(before)
    .where(eq(thread.id, before.id))
    .returning({ assigneeId: thread.assigneeId, was: before.status });
  return { assigneeId: row?.assigneeId ?? null, reopened: row?.was === "done" };
}

export type NewMessage = typeof message.$inferInsert;

/** Inserts a message; false when another run already stored it. */
export async function insertMessage(db: DbExecutor, row: NewMessage): Promise<boolean> {
  const inserted = await db
    .insert(message)
    .values(row)
    .onConflictDoNothing({ target: [message.mailboxId, message.gmailId] })
    .returning({ id: message.id });
  return inserted.length === 1;
}

export async function insertParticipants(
  db: DbExecutor,
  rows: (typeof participant.$inferInsert)[],
): Promise<void> {
  if (rows.length > 0) await db.insert(participant).values(rows);
}

export async function insertAttachments(
  db: DbExecutor,
  rows: (typeof attachment.$inferInsert)[],
): Promise<void> {
  if (rows.length > 0) await db.insert(attachment).values(rows);
}

export async function insertThreadClients(
  db: DbExecutor,
  threadId: string,
  links: readonly { clientId: string; match: string }[],
): Promise<void> {
  if (links.length === 0) return;
  await db
    .insert(threadClient)
    .values(links.map((l) => ({ threadId, clientId: l.clientId, match: l.match })))
    .onConflictDoNothing();
}

/** Applies Gmail's labels to a stored message; false when it isn't stored. */
export async function updateMessageLabels(
  db: DbExecutor,
  mailboxId: string,
  gmailId: string,
  set: { labelIds: string[]; unread: boolean; trashed: boolean },
): Promise<boolean> {
  const rows = await db
    .update(message)
    .set(set)
    .where(and(eq(message.mailboxId, mailboxId), eq(message.gmailId, gmailId)))
    .returning({ id: message.id });
  return rows.length === 1;
}

/** Removes a message Gmail deleted, and its thread once empty (kept while an answer in it waits). */
export async function removeMessage(db: Db, mailboxId: string, gmailId: string): Promise<boolean> {
  return db.transaction(async (tx) => removeMessageIn(tx, mailboxId, gmailId));
}

async function removeMessageIn(
  db: DbExecutor,
  mailboxId: string,
  gmailId: string,
): Promise<boolean> {
  // The thread first, as closing it does, so the two can't deadlock.
  await db.execute(sql`
    SELECT 1 FROM mail.thread t
     WHERE t.id = (SELECT m.thread_id FROM mail.message m
                    WHERE m.mailbox_id = ${mailboxId} AND m.gmail_id = ${gmailId})
       FOR UPDATE`);
  const [gone] = await db
    .delete(message)
    .where(and(eq(message.mailboxId, mailboxId), eq(message.gmailId, gmailId)))
    .returning({ threadId: message.threadId });
  if (!gone) return false;
  await db.delete(thread).where(
    and(
      eq(thread.id, gone.threadId),
      sql`NOT EXISTS (SELECT 1 FROM mail.message m WHERE m.thread_id = ${thread.id})`,
      sql`NOT EXISTS (SELECT 1 FROM mail.outgoing o
                         WHERE o.thread_id = ${thread.id} AND o.status IN ('queued', 'failed'))`,
    ),
  );
  return true;
}

/**
 * Records a finished sync on a mailbox that is still active (a pause or a
 * disconnect meanwhile wins). `historyId` undefined keeps the cursor.
 */
export async function recordSync(
  db: DbExecutor,
  id: string,
  set: { lastSyncAt?: Date; historyId?: string | null },
): Promise<boolean> {
  const rows = await db
    .update(mailbox)
    .set(set)
    .where(and(eq(mailbox.id, id), eq(mailbox.status, "active")))
    .returning({ id: mailbox.id });
  return rows.length === 1;
}

/** Puts an active mailbox in `error` (Google refused its token). */
export async function failMailbox(db: DbExecutor, id: string, errorCode: string): Promise<boolean> {
  const rows = await db
    .update(mailbox)
    .set({ status: "error", errorCode, version: sql`${mailbox.version} + 1` })
    .where(and(eq(mailbox.id, id), eq(mailbox.status, "active")))
    .returning({ id: mailbox.id });
  return rows.length === 1;
}
