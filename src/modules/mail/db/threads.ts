import { and, asc, eq, inArray, ne, sql, type SQL } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { attachment, message, participant, thread, threadClient } from "./schema";

/**
 * Reading threads and changing their Gmail flags (service/threads.ts). Mail
 * tables only; who may see a mailbox is decided by the service.
 */

/** `open`, `assigned` and `done` are a shared inbox's queue; it has no inbox or archive of its own. */
export const FOLDERS = ["inbox", "open", "assigned", "done", "sent", "archive", "trash"] as const;
export type Folder = (typeof FOLDERS)[number];

const live = sql`NOT m.trashed`;
const anyLive = sql`EXISTS (SELECT 1 FROM mail.message m WHERE m.thread_id = t.id AND ${live})`;
const FOLDER_SQL: Record<Folder, SQL> = {
  inbox: sql`EXISTS (SELECT 1 FROM mail.message m WHERE m.thread_id = t.id AND ${live} AND 'INBOX' = ANY(m.label_ids))`,
  open: sql`t.status = 'open' AND ${anyLive}`,
  assigned: sql`t.status = 'assigned' AND ${anyLive}`,
  done: sql`t.status = 'done' AND ${anyLive}`,
  sent: sql`EXISTS (SELECT 1 FROM mail.message m WHERE m.thread_id = t.id AND ${live} AND 'SENT' = ANY(m.label_ids))`,
  archive: sql`NOT EXISTS (SELECT 1 FROM mail.message m WHERE m.thread_id = t.id AND ${live} AND 'INBOX' = ANY(m.label_ids))
               AND EXISTS (SELECT 1 FROM mail.message m WHERE m.thread_id = t.id AND ${live})`,
  trash: sql`NOT EXISTS (SELECT 1 FROM mail.message m WHERE m.thread_id = t.id AND ${live})`,
};

export type ThreadListRow = {
  id: string;
  mailbox_id: string;
  subject: string;
  last_message_at: Date;
  status: string | null;
  assignee_id: string | null;
  unread: number;
  messages: number;
  snippet: string | null;
  from_name: string | null;
  from_address: string | null;
  client_ids: string[];
  domain_only: boolean;
  has_attachments: boolean;
};

const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** A page of a mailbox's threads in a folder, newest first (keyset on last message time and id). */
export async function selectThreads(
  db: DbExecutor,
  input: {
    mailboxIds: readonly string[];
    folder: Folder | null;
    clientId?: string;
    q?: string;
    before?: { at: Date; id: string };
    limit: number;
  },
): Promise<ThreadListRow[]> {
  if (input.mailboxIds.length === 0) return [];
  const where: SQL[] = [
    sql`t.mailbox_id IN (${sql.join(
      input.mailboxIds.map((id) => sql`${id}::uuid`),
      sql`, `,
    )})`,
  ];
  if (input.folder) where.push(FOLDER_SQL[input.folder]);
  if (input.clientId) {
    where.push(
      sql`EXISTS (SELECT 1 FROM mail.thread_client c WHERE c.thread_id = t.id AND c.client_id = ${input.clientId}
                    AND c.match <> 'removed')`,
    );
  }
  if (input.q) {
    const pattern = like(input.q);
    where.push(sql`(t.subject ILIKE ${pattern} OR EXISTS (
      SELECT 1 FROM mail.message m JOIN mail.participant p ON p.message_id = m.id
       WHERE m.thread_id = t.id AND (p.address ILIKE ${pattern} OR p.name ILIKE ${pattern})))`);
  }
  if (input.before) {
    where.push(sql`(t.last_message_at, t.id) < (${input.before.at}, ${input.before.id}::uuid)`);
  }
  const { rows } = await db.execute<ThreadListRow>(sql`
    SELECT t.id, t.mailbox_id, t.subject, t.last_message_at, t.status, t.assignee_id,
           (SELECT count(*) FROM mail.message m WHERE m.thread_id = t.id AND m.unread AND ${live})::int AS unread,
           (SELECT count(*) FROM mail.message m WHERE m.thread_id = t.id)::int AS messages,
           lm.snippet, lm.from_name, lm.from_address,
           COALESCE((SELECT array_agg(c.client_id ORDER BY c.client_id) FROM mail.thread_client c
                      WHERE c.thread_id = t.id AND c.match <> 'removed'), '{}') AS client_ids,
           ${
             input.clientId
               ? sql`EXISTS (SELECT 1 FROM mail.thread_client c WHERE c.thread_id = t.id
                              AND c.client_id = ${input.clientId} AND c.match = 'domain')`
               : sql`(EXISTS (SELECT 1 FROM mail.thread_client c
                                WHERE c.thread_id = t.id AND c.match = 'domain')
                      AND NOT EXISTS (SELECT 1 FROM mail.thread_client c
                                       WHERE c.thread_id = t.id AND c.match IN ('exact', 'manual')))`
           } AS domain_only,
           EXISTS (SELECT 1 FROM mail.message m JOIN mail.attachment a ON a.message_id = m.id
                    WHERE m.thread_id = t.id AND a.content_id IS NULL) AS has_attachments
      FROM mail.thread t
      LEFT JOIN LATERAL (
        SELECT m.snippet, m.from_name, p.address::text AS from_address
          FROM mail.message m
          LEFT JOIN mail.participant p
            ON p.message_id = m.id AND p.role = 'from' AND p.position = 0
         WHERE m.thread_id = t.id
         ORDER BY m.sent_at DESC
         LIMIT 1) lm ON TRUE
     WHERE ${sql.join(where, sql` AND `)}
     ORDER BY t.last_message_at DESC NULLS LAST, t.id DESC NULLS LAST
     LIMIT ${input.limit}`);
  return rows;
}

/** Unread threads in each mailbox's inbox. */
export async function selectUnreadCounts(
  db: DbExecutor,
  mailboxIds: readonly string[],
): Promise<Map<string, number>> {
  if (mailboxIds.length === 0) return new Map();
  // Reads only unread live messages (partial index message_unread_idx).
  const { rows } = await db.execute<{ mailbox_id: string; n: number }>(sql`
    SELECT m.mailbox_id, count(DISTINCT m.thread_id)::int AS n
      FROM mail.message m
     WHERE m.mailbox_id IN (${sql.join(
       mailboxIds.map((id) => sql`${id}::uuid`),
       sql`, `,
     )})
       AND m.unread AND NOT m.trashed AND 'INBOX' = ANY(m.label_ids)
     GROUP BY m.mailbox_id`);
  return new Map(rows.map((r) => [r.mailbox_id, r.n]));
}

export type ThreadRow = typeof thread.$inferSelect;

export async function selectThread(db: DbExecutor, id: string): Promise<ThreadRow | null> {
  const [row] = await db.select().from(thread).where(eq(thread.id, id));
  return row ?? null;
}

export async function selectMessages(db: DbExecutor, threadId: string) {
  return db
    .select()
    .from(message)
    .where(eq(message.threadId, threadId))
    .orderBy(asc(message.sentAt));
}

export async function selectParticipants(db: DbExecutor, messageIds: readonly string[]) {
  if (messageIds.length === 0) return [];
  return db
    .select()
    .from(participant)
    .where(inArray(participant.messageId, [...messageIds]))
    .orderBy(asc(participant.role), asc(participant.position));
}

export async function selectAttachments(db: DbExecutor, messageIds: readonly string[]) {
  if (messageIds.length === 0) return [];
  return db
    .select()
    .from(attachment)
    .where(inArray(attachment.messageId, [...messageIds]))
    .orderBy(asc(attachment.messageId), asc(attachment.gmailAttachmentId));
}

export async function selectThreadClients(db: DbExecutor, threadId: string) {
  return db
    .select({ clientId: threadClient.clientId, match: threadClient.match })
    .from(threadClient)
    .where(and(eq(threadClient.threadId, threadId), ne(threadClient.match, "removed")));
}

/**
 * Applies a label change to the thread's messages here (Gmail gets the same
 * change from the `mail.modify` job). Returns the Gmail ids changed.
 */
export async function relabelThread(
  db: DbExecutor,
  threadId: string,
  add: readonly string[],
  remove: readonly string[],
  scope: "live" | "trashed",
): Promise<string[]> {
  const addArr = sql`ARRAY[${sql.join(
    add.map((l) => sql`${l}`),
    sql`, `,
  )}]::text[]`;
  const removeArr = sql`ARRAY[${sql.join(
    remove.map((l) => sql`${l}`),
    sql`, `,
  )}]::text[]`;
  const { rows } = await db.execute<{ gmail_id: string }>(sql`
    WITH next AS (
      SELECT m.id,
             ARRAY(SELECT DISTINCT l FROM unnest(m.label_ids || ${addArr}) l
                    WHERE l <> ALL(${removeArr}) ORDER BY l) AS labels
        FROM mail.message m
       WHERE m.thread_id = ${threadId} AND ${scope === "live" ? sql`NOT m.trashed` : sql`m.trashed`}
       FOR UPDATE OF m)
    UPDATE mail.message m
       SET label_ids = next.labels,
           unread = 'UNREAD' = ANY(next.labels),
           trashed = 'TRASH' = ANY(next.labels) OR 'SPAM' = ANY(next.labels)
      FROM next
     WHERE m.id = next.id AND m.label_ids IS DISTINCT FROM next.labels
    RETURNING m.gmail_id`);
  return rows.map((r) => r.gmail_id);
}
