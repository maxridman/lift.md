import { and, asc, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { message, outgoing } from "./schema";

/** Data access for messages written here (service/compose.ts, service/send.ts). */
export type OutgoingRow = typeof outgoing.$inferSelect;

/** False when a row with this id already exists (the form was sent twice). */
export async function insertOutgoing(
  db: DbExecutor,
  row: typeof outgoing.$inferInsert,
): Promise<boolean> {
  const rows = await db
    .insert(outgoing)
    .values(row)
    .onConflictDoNothing({ target: outgoing.id })
    .returning({ id: outgoing.id });
  return rows.length === 1;
}

export async function selectOutgoing(db: DbExecutor, id: string): Promise<OutgoingRow | null> {
  const [row] = await db.select().from(outgoing).where(eq(outgoing.id, id));
  return row ?? null;
}

/**
 * Takes a queued message for one sending attempt. Null when it is no longer
 * queued, or another attempt began after `staleBefore`. The row is as it was
 * before: with `attemptedAt`, an earlier attempt may already have sent it; with
 * `errorCode` too, its writer saw that and asked for it again.
 */
export async function claimOutgoing(
  db: DbExecutor,
  id: string,
  at: Date,
  staleBefore: Date,
): Promise<OutgoingRow | null> {
  const [before] = await db
    .select()
    .from(outgoing)
    .where(and(eq(outgoing.id, id), eq(outgoing.status, "queued")))
    .for("update");
  if (!before || (before.attemptedAt && before.attemptedAt >= staleBefore)) return null;
  await db.update(outgoing).set({ attemptedAt: at, errorCode: null }).where(eq(outgoing.id, id));
  return before;
}

/** Undoes a claim whose attempt surely sent nothing, so the next one needn't doubt it. */
export async function releaseOutgoing(db: DbExecutor, row: OutgoingRow, at: Date): Promise<void> {
  await db
    .update(outgoing)
    .set({ attemptedAt: row.attemptedAt, errorCode: row.errorCode })
    .where(
      and(eq(outgoing.id, row.id), eq(outgoing.status, "queued"), eq(outgoing.attemptedAt, at)),
    );
}

/** Queued before the cutoff and not tried since. */
const untouched = (before: Date) =>
  and(
    lt(outgoing.queuedAt, before),
    or(isNull(outgoing.attemptedAt), lt(outgoing.attemptedAt, before)),
  );

/** Moves a message on from `from`; false when it was no longer there, or tried since the cutoff. */
export async function moveOutgoing(
  db: DbExecutor,
  id: string,
  from: "queued" | "failed",
  set:
    | {
        status: "sent";
        gmailId: string;
        sentAt: Date;
        errorCode: null;
        refusedAddresses: string[];
      }
    | { status: "failed"; errorCode: string }
    | { status: "queued"; queuedAt: Date }
    | { status: "discarded" },
  untouchedSince?: Date,
): Promise<boolean> {
  const rows = await db
    .update(outgoing)
    .set(set)
    .where(
      and(
        eq(outgoing.id, id),
        eq(outgoing.status, from),
        untouchedSince ? untouched(untouchedSince) : undefined,
      ),
    )
    .returning({ id: outgoing.id });
  return rows.length === 1;
}

/**
 * Messages of a mailbox (or one conversation) that are not in the synced mail
 * yet: on their way, not sent, or sent moments ago. One that some recipients
 * did not get stays until `refusedAfter`.
 */
export async function selectOpenOutgoing(
  db: DbExecutor,
  where: { mailboxId: string; threadId?: string },
  after: { sent: Date; refused: Date },
): Promise<OutgoingRow[]> {
  return db
    .select()
    .from(outgoing)
    .where(
      and(
        eq(outgoing.mailboxId, where.mailboxId),
        where.threadId ? eq(outgoing.threadId, where.threadId) : undefined,
        or(
          inArray(outgoing.status, ["queued", "failed"]),
          and(
            eq(outgoing.status, "sent"),
            sql`${outgoing.sentAt} > ${after.sent}`,
            sql`NOT EXISTS (SELECT 1 FROM ${message} m
                             WHERE m.mailbox_id = ${outgoing.mailboxId}
                               AND m.gmail_id = ${outgoing.gmailId})`,
          ),
          and(
            eq(outgoing.status, "sent"),
            sql`cardinality(${outgoing.refusedAddresses}) > 0`,
            sql`${outgoing.sentAt} > ${after.refused}`,
          ),
        ),
      ),
    )
    .orderBy(desc(outgoing.requestedAt))
    .limit(50);
}

/** Queued messages no attempt has touched since the cutoff (their job was lost). */
export async function selectStuckOutgoing(db: DbExecutor, before: Date): Promise<string[]> {
  const rows = await db
    .select({ id: outgoing.id })
    .from(outgoing)
    .where(and(eq(outgoing.status, "queued"), untouched(before)))
    .orderBy(asc(outgoing.queuedAt))
    .limit(100);
  return rows.map((r) => r.id);
}

/** One message with its thread and mailbox ids, for quoting. */
export async function selectMessage(db: DbExecutor, id: string) {
  const [row] = await db.select().from(message).where(eq(message.id, id));
  return row ?? null;
}
