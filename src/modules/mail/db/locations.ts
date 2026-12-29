import { and, eq, gte, inArray, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { message, messageLocation, thread } from "./schema";

/** Data access for where a Zoho mailbox's messages lie (service/sync-imap.ts, service/mail-client.ts). */
export type LocationRow = typeof messageLocation.$inferSelect;
export type Place = Pick<LocationRow, "folder" | "uidValidity" | "uid">;

/** Rows per statement, well under Postgres' limit of 65,535 values. */
const CHUNK = 1000;
function* chunks<T>(list: readonly T[]): Generator<T[]> {
  for (let i = 0; i < list.length; i += CHUNK) yield list.slice(i, i + CHUNK);
}

const at = (mailboxId: string, p: Place) =>
  and(
    eq(messageLocation.mailboxId, mailboxId),
    eq(messageLocation.folder, p.folder),
    eq(messageLocation.uidValidity, p.uidValidity),
    eq(messageLocation.uid, p.uid),
  );

/** The places of messages received since a time. */
export async function selectLocationsSince(
  db: DbExecutor,
  mailboxId: string,
  since: Date,
): Promise<LocationRow[]> {
  return db
    .select()
    .from(messageLocation)
    .where(and(eq(messageLocation.mailboxId, mailboxId), gte(messageLocation.internalDate, since)));
}

export async function selectLocationsOf(
  db: DbExecutor,
  mailboxId: string,
  keys: readonly string[],
): Promise<LocationRow[]> {
  const out: LocationRow[] = [];
  for (const part of chunks(keys)) {
    out.push(
      ...(await db
        .select()
        .from(messageLocation)
        .where(
          and(eq(messageLocation.mailboxId, mailboxId), inArray(messageLocation.messageKey, part)),
        )),
    );
  }
  return out;
}

export async function upsertLocations(
  db: DbExecutor,
  rows: readonly (typeof messageLocation.$inferInsert)[],
): Promise<void> {
  for (const part of chunks(rows)) {
    await db
      .insert(messageLocation)
      .values(part)
      .onConflictDoUpdate({
        target: [
          messageLocation.mailboxId,
          messageLocation.folder,
          messageLocation.uidValidity,
          messageLocation.uid,
        ],
        set: {
          messageKey: sql`excluded.message_key`,
          seen: sql`excluded.seen`,
          internalDate: sql`excluded.internal_date`,
          missing: sql`excluded.missing`,
        },
      });
  }
}

export async function deleteLocations(
  db: DbExecutor,
  mailboxId: string,
  places: readonly Place[],
): Promise<void> {
  for (const p of places) await db.delete(messageLocation).where(at(mailboxId, p));
}

export async function deleteMailboxLocations(db: DbExecutor, mailboxId: string): Promise<void> {
  await db.delete(messageLocation).where(eq(messageLocation.mailboxId, mailboxId));
}

/** The labels these messages have now, by key (only messages the mailbox holds). */
export async function selectLabels(
  db: DbExecutor,
  mailboxId: string,
  keys: readonly string[],
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  for (const part of chunks(keys)) {
    const rows = await db
      .select({ key: message.gmailId, labels: message.labelIds })
      .from(message)
      .where(and(eq(message.mailboxId, mailboxId), inArray(message.gmailId, part)));
    for (const r of rows) out.set(r.key, r.labels);
  }
  return out;
}

/** What a stored message is found by when its known places no longer hold. */
export async function selectMessageIdentity(db: DbExecutor, mailboxId: string, key: string) {
  const [row] = await db
    .select({ rfcMessageId: message.rfcMessageId, direction: message.direction })
    .from(message)
    .where(and(eq(message.mailboxId, mailboxId), eq(message.gmailId, key)));
  return row ?? null;
}

/** The conversation of the newest message held among these Message-IDs. */
export async function selectConversationOf(
  db: DbExecutor,
  mailboxId: string,
  rfcMessageIds: readonly string[],
): Promise<string | null> {
  if (rfcMessageIds.length === 0) return null;
  const [row] = await db
    .select({ id: thread.gmailThreadId })
    .from(message)
    .innerJoin(thread, eq(thread.id, message.threadId))
    .where(and(eq(message.mailboxId, mailboxId), inArray(message.rfcMessageId, [...rfcMessageIds])))
    .orderBy(sql`${message.sentAt} DESC`)
    .limit(1);
  return row?.id ?? null;
}
