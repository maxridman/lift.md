import { and, asc, eq, inArray, lt, ne, or, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { inboxMember, mailbox, mailboxSecret, oauthCode } from "./schema";

/**
 * Data access for mailboxes, their sealed tokens and OAuth codes (service/
 * mailboxes.ts). Mail tables only. Secrets are read only by the worker paths.
 */
export type MailboxRow = typeof mailbox.$inferSelect;
export interface SealedRow {
  ciphertext: Buffer;
  nonce: Buffer;
  keyVersion: number;
}

export async function selectMailbox(db: DbExecutor, id: string): Promise<MailboxRow | null> {
  const [row] = await db.select().from(mailbox).where(eq(mailbox.id, id));
  return row ?? null;
}

/** The mailbox row locked for the caller's transaction (concurrent callbacks wait). */
export async function lockMailbox(db: DbExecutor, id: string): Promise<MailboxRow | null> {
  const [row] = await db.select().from(mailbox).where(eq(mailbox.id, id)).for("update");
  return row ?? null;
}

/** The live (not disconnected) mailbox with this address, locked for the caller's change. */
export async function selectLiveMailboxByAddress(
  db: DbExecutor,
  address: string,
): Promise<MailboxRow | null> {
  const [row] = await db
    .select()
    .from(mailbox)
    .where(and(eq(mailbox.address, address), ne(mailbox.status, "disconnected")))
    .for("update");
  return row ?? null;
}

export async function insertMailbox(
  db: DbExecutor,
  row: typeof mailbox.$inferInsert,
): Promise<void> {
  await db.insert(mailbox).values(row);
}

/** Changes status columns when the version still matches; returns the new row or null. */
export async function updateMailbox(
  db: DbExecutor,
  id: string,
  version: number,
  set: Partial<
    Pick<
      MailboxRow,
      "status" | "errorCode" | "disconnectedAt" | "displayName" | "historyId" | "lastSyncAt"
    >
  >,
): Promise<MailboxRow | null> {
  const [row] = await db
    .update(mailbox)
    .set({ ...set, version: version + 1 })
    .where(and(eq(mailbox.id, id), eq(mailbox.version, version)))
    .returning();
  return row ?? null;
}

/** The user's own live personal mailbox and the live shared ones they belong to. */
export async function selectMailboxesOf(db: DbExecutor, userId: string): Promise<MailboxRow[]> {
  return db
    .select()
    .from(mailbox)
    .where(
      and(
        ne(mailbox.status, "disconnected"),
        or(
          eq(mailbox.ownerId, userId),
          inArray(
            mailbox.id,
            db
              .select({ id: inboxMember.mailboxId })
              .from(inboxMember)
              .where(eq(inboxMember.userId, userId)),
          ),
        ),
      ),
    )
    .orderBy(asc(mailbox.kind), asc(mailbox.address));
}

export async function selectSharedMailboxes(db: DbExecutor): Promise<MailboxRow[]> {
  return db
    .select()
    .from(mailbox)
    .where(and(eq(mailbox.kind, "shared"), ne(mailbox.status, "disconnected")))
    .orderBy(asc(mailbox.address));
}

export async function selectMembers(db: DbExecutor, mailboxIds: readonly string[]) {
  if (!mailboxIds.length) return [];
  return db
    .select({ mailboxId: inboxMember.mailboxId, userId: inboxMember.userId })
    .from(inboxMember)
    .where(inArray(inboxMember.mailboxId, [...mailboxIds]));
}

export async function isMember(db: DbExecutor, mailboxId: string, userId: string) {
  const [row] = await db
    .select({ one: sql<number>`1` })
    .from(inboxMember)
    .where(and(eq(inboxMember.mailboxId, mailboxId), eq(inboxMember.userId, userId)));
  return row !== undefined;
}

/** isMember, holding the membership so it can't be removed before the caller's transaction ends. */
export async function lockMember(
  db: DbExecutor,
  mailboxId: string,
  userId: string,
): Promise<boolean> {
  const rows = await db
    .select({ userId: inboxMember.userId })
    .from(inboxMember)
    .where(and(eq(inboxMember.mailboxId, mailboxId), eq(inboxMember.userId, userId)))
    .for("key share");
  return rows.length === 1;
}

export async function insertMember(
  db: DbExecutor,
  row: { mailboxId: string; userId: string; addedBy: string; addedAt: Date },
): Promise<boolean> {
  const rows = await db
    .insert(inboxMember)
    .values(row)
    .onConflictDoNothing()
    .returning({ userId: inboxMember.userId });
  return rows.length === 1;
}

export async function deleteMember(db: DbExecutor, mailboxId: string, userId: string) {
  const rows = await db
    .delete(inboxMember)
    .where(and(eq(inboxMember.mailboxId, mailboxId), eq(inboxMember.userId, userId)))
    .returning({ userId: inboxMember.userId });
  return rows.length === 1;
}

export async function insertOauthCode(
  db: DbExecutor,
  row: {
    id: string;
    mailboxId: string;
    userId: string;
    sealed: SealedRow;
    expiresAt: Date;
  },
): Promise<void> {
  await db.insert(oauthCode).values({
    id: row.id,
    mailboxId: row.mailboxId,
    userId: row.userId,
    ...row.sealed,
    expiresAt: row.expiresAt,
  });
}

export async function hasPendingCode(db: DbExecutor, mailboxId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: oauthCode.id })
    .from(oauthCode)
    .where(eq(oauthCode.mailboxId, mailboxId))
    .limit(1);
  return row !== undefined;
}

/** Takes a code once: the row is deleted in the same statement. */
/** Drops a mailbox's leftover codes, so a fresh consent is not refused. */
export async function deleteOauthCodesFor(db: DbExecutor, mailboxId: string): Promise<void> {
  await db.delete(oauthCode).where(eq(oauthCode.mailboxId, mailboxId));
}

export async function takeOauthCode(db: DbExecutor, id: string) {
  const [row] = await db.delete(oauthCode).where(eq(oauthCode.id, id)).returning();
  return row ?? null;
}

export async function deleteExpiredOauthCodes(db: DbExecutor, now: Date): Promise<number> {
  const rows = await db
    .delete(oauthCode)
    .where(lt(oauthCode.expiresAt, now))
    .returning({ id: oauthCode.id });
  return rows.length;
}

export async function upsertSecret(
  db: DbExecutor,
  row: { mailboxId: string; sealed: SealedRow; scope: string; at: Date },
): Promise<void> {
  const values = { ...row.sealed, scope: row.scope, rotatedAt: row.at };
  await db
    .insert(mailboxSecret)
    .values({ mailboxId: row.mailboxId, ...values })
    .onConflictDoUpdate({ target: mailboxSecret.mailboxId, set: values });
}

export async function selectSecret(db: DbExecutor, mailboxId: string): Promise<SealedRow | null> {
  const [row] = await db
    .select({
      ciphertext: mailboxSecret.ciphertext,
      nonce: mailboxSecret.nonce,
      keyVersion: mailboxSecret.keyVersion,
    })
    .from(mailboxSecret)
    .where(eq(mailboxSecret.mailboxId, mailboxId));
  return row ?? null;
}

export async function deleteSecret(db: DbExecutor, mailboxId: string): Promise<void> {
  await db.delete(mailboxSecret).where(eq(mailboxSecret.mailboxId, mailboxId));
}
