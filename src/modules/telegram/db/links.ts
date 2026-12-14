import { and, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { linkCode, userLink } from "./schema";

export type LinkRow = typeof userLink.$inferSelect;

/** Data access for telegram.user_link and link_code; only the telegram services call it. */
export async function selectLiveLinkByUser(
  tx: DbExecutor,
  userId: string,
): Promise<LinkRow | undefined> {
  const [row] = await tx
    .select()
    .from(userLink)
    .where(and(eq(userLink.userId, userId), isNull(userLink.unlinkedAt)));
  return row;
}

export async function selectLiveLinkByTg(
  tx: DbExecutor,
  tgUserId: number,
): Promise<LinkRow | undefined> {
  const [row] = await tx
    .select()
    .from(userLink)
    .where(and(eq(userLink.tgUserId, tgUserId), isNull(userLink.unlinkedAt)));
  return row;
}

export async function selectLiveLinks(tx: DbExecutor): Promise<LinkRow[]> {
  return tx
    .select()
    .from(userLink)
    .where(isNull(userLink.unlinkedAt))
    .orderBy(desc(userLink.linkedAt));
}

/**
 * Live links named by an @mention: by stored username (any case; the
 * caller passes lower case) or by Telegram user id. A username is held by
 * one live link at a time (touchLink clears stale copies).
 */
export async function selectLiveLinksMentioned(
  tx: DbExecutor,
  usernames: readonly string[],
  tgUserIds: readonly number[],
): Promise<LinkRow[]> {
  if (usernames.length === 0 && tgUserIds.length === 0) return [];
  const named = [
    ...(usernames.length > 0
      ? [inArray(sql<string>`lower(${userLink.tgUsername})`, [...usernames])]
      : []),
    ...(tgUserIds.length > 0 ? [inArray(userLink.tgUserId, [...tgUserIds])] : []),
  ];
  return tx
    .select()
    .from(userLink)
    .where(and(isNull(userLink.unlinkedAt), or(...named)))
    .orderBy(desc(userLink.lastSeenAt));
}

export async function insertLink(tx: DbExecutor, row: typeof userLink.$inferInsert): Promise<void> {
  await tx.insert(userLink).values(row);
}

export async function endLink(tx: DbExecutor, id: string, by: string, at: Date): Promise<void> {
  await tx
    .update(userLink)
    .set({ unlinkedAt: at, unlinkedBy: by })
    .where(and(eq(userLink.id, id), isNull(userLink.unlinkedAt)));
}

export async function touchLink(
  tx: DbExecutor,
  id: string,
  set: { at: Date; tgUsername: string | null; tgName: string; languageCode: string | null },
): Promise<void> {
  await tx
    .update(userLink)
    .set({
      lastSeenAt: set.at,
      tgUsername: set.tgUsername,
      tgName: set.tgName,
      languageCode: set.languageCode,
    })
    .where(eq(userLink.id, id));
  if (set.tgUsername) {
    // Telegram usernames are unique: another link that still holds this one is stale (that
    // person renamed), so an @mention never reaches them by it.
    await tx
      .update(userLink)
      .set({ tgUsername: null })
      .where(
        and(
          isNull(userLink.unlinkedAt),
          sql`${userLink.id} <> ${id}`,
          sql`lower(${userLink.tgUsername}) = lower(${set.tgUsername})`,
        ),
      );
  }
}

/** The person's /language choice (their own preference). */
export async function setBotLocale(tx: DbExecutor, id: string, locale: "ro" | "ru"): Promise<void> {
  await tx.update(userLink).set({ botLocale: locale }).where(eq(userLink.id, id));
}

/** Replaces the user's unused codes with a new one (one live code per user). */
export async function replaceCode(
  tx: DbExecutor,
  row: { codeHash: string; userId: string; expiresAt: Date },
  at: Date,
): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext('telegram.link_code'), hashtext(${row.userId}))`,
  );
  await tx
    .update(linkCode)
    .set({ usedAt: at })
    .where(and(eq(linkCode.userId, row.userId), isNull(linkCode.usedAt)));
  await tx.insert(linkCode).values({ ...row, createdAt: at });
}

/** Takes a live code (unused, not expired): marks it used and answers its user. */
export async function takeCode(
  tx: DbExecutor,
  codeHash: string,
  at: Date,
): Promise<string | undefined> {
  const [row] = await tx
    .update(linkCode)
    .set({ usedAt: at })
    .where(
      and(eq(linkCode.codeHash, codeHash), isNull(linkCode.usedAt), gt(linkCode.expiresAt, at)),
    )
    .returning({ userId: linkCode.userId });
  return row?.userId;
}

export async function countCodesSince(
  tx: DbExecutor,
  userId: string,
  since: Date,
): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(linkCode)
    .where(and(eq(linkCode.userId, userId), gt(linkCode.createdAt, since)));
  return row?.n ?? 0;
}
