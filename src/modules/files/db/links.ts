import { and, count, desc, eq, gt, isNull, lt, max, or, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { link, linkAttempt, type LINK_EVENTS, linkEvent } from "./schema";

/** Data access for external links (service/links.ts, service/public-link.ts; ADR-111). */
export type LinkRow = typeof link.$inferSelect;

export async function insertLink(db: DbExecutor, row: typeof link.$inferInsert): Promise<void> {
  await db.insert(link).values(row);
}

export async function selectLinkByToken(
  db: DbExecutor,
  tokenHash: string,
): Promise<LinkRow | null> {
  const [row] = await db.select().from(link).where(eq(link.tokenHash, tokenHash));
  return row ?? null;
}

export async function selectLink(db: DbExecutor, id: string): Promise<LinkRow | null> {
  const [row] = await db.select().from(link).where(eq(link.id, id));
  return row ?? null;
}

/**
 * Links still open, then those ended after `endedSince`, newest first: this
 * person's own, and with `shared` every link to something in Shared Files.
 */
export async function selectLinks(
  db: DbExecutor,
  options: { userId: string; shared: boolean; endedSince: Date; now: Date; limit: number },
): Promise<LinkRow[]> {
  const inShared = sql`(
    EXISTS (SELECT 1 FROM files.folder f WHERE f.id = ${link.folderId} AND f.space = 'shared')
    OR EXISTS (SELECT 1 FROM files.entry e WHERE e.id = ${link.entryId} AND e.space = 'shared'))`;
  return db
    .select()
    .from(link)
    .where(
      and(
        gt(link.expiresAt, options.endedSince),
        or(isNull(link.closedAt), gt(link.closedAt, options.endedSince)),
        options.shared
          ? or(eq(link.createdBy, options.userId), inShared)
          : eq(link.createdBy, options.userId),
      ),
    )
    .orderBy(
      desc(and(isNull(link.closedAt), gt(link.expiresAt, options.now))!),
      desc(link.createdAt),
      desc(link.id),
    )
    .limit(options.limit);
}

/** Whether what a link points at is in Shared Files (in the bin too). */
export async function targetIsShared(
  db: DbExecutor,
  row: Pick<LinkRow, "entryId" | "folderId">,
): Promise<boolean> {
  const { rows } = await db.execute(sql`
    SELECT 1 FROM files.folder WHERE id = ${row.folderId} AND space = 'shared'
    UNION ALL
    SELECT 1 FROM files.entry WHERE id = ${row.entryId} AND space = 'shared'`);
  return rows.length > 0;
}

/** Downloads per link: how many, and the last one. */
export async function selectDownloads(
  db: DbExecutor,
  linkIds: string[],
): Promise<Map<string, { count: number; last: Date }>> {
  if (linkIds.length === 0) return new Map();
  const rows = await db
    .select({ linkId: linkEvent.linkId, n: count(), last: max(linkEvent.at) })
    .from(linkEvent)
    .where(and(sql`${linkEvent.linkId} IN ${linkIds}`, eq(linkEvent.kind, "downloaded")))
    .groupBy(linkEvent.linkId);
  return new Map(rows.flatMap((r) => (r.last ? [[r.linkId, { count: r.n, last: r.last }]] : [])));
}

/** Closes an open link; `by` null when it closes itself. False when it was closed already. */
export async function closeLink(
  db: DbExecutor,
  id: string,
  by: string | null,
  at: Date,
): Promise<boolean> {
  const rows = await db
    .update(link)
    .set({ closedAt: at, closedBy: by })
    .where(and(eq(link.id, id), isNull(link.closedAt)))
    .returning({ id: link.id });
  return rows.length > 0;
}

/** Holds the link's row until the transaction ends; null when it is closed. */
export async function lockOpenLink(db: DbExecutor, id: string): Promise<LinkRow | null> {
  const [row] = await db
    .select()
    .from(link)
    .where(and(eq(link.id, id), isNull(link.closedAt)))
    .for("no key update");
  return row ?? null;
}

/**
 * Counts one password try before the password is looked at, for the visitor
 * and for the link, so tries at the same moment can't go past either limit.
 * False (and nothing counted) when a limit is reached.
 */
export async function reserveTry(
  db: DbExecutor,
  id: string,
  addressHash: string,
  now: Date,
  limits: { perWindow: number; windowMs: number; total: number },
): Promise<boolean> {
  const windowOpen = new Date(now.getTime() - limits.windowMs);
  const row = await lockOpenLink(db, id);
  if (!row || row.failedAttempts >= limits.total) return false;
  const counted = await db
    .insert(linkAttempt)
    .values({ linkId: id, addressHash, windowStart: now, count: 1 })
    .onConflictDoUpdate({
      target: [linkAttempt.linkId, linkAttempt.addressHash],
      set: {
        count: sql`CASE WHEN ${linkAttempt.windowStart} <= ${windowOpen} THEN 1 ELSE ${linkAttempt.count} + 1 END`,
        windowStart: sql`CASE WHEN ${linkAttempt.windowStart} <= ${windowOpen} THEN ${now} ELSE ${linkAttempt.windowStart} END`,
      },
      setWhere: sql`${linkAttempt.windowStart} <= ${windowOpen} OR ${linkAttempt.count} < ${limits.perWindow}`,
    })
    .returning({ count: linkAttempt.count });
  if (counted.length === 0) return false;
  await db
    .update(link)
    .set({ failedAttempts: sql`${link.failedAttempts} + 1` })
    .where(eq(link.id, id));
  return true;
}

/** Takes a counted try back: the password was right. */
export async function forgiveTry(db: DbExecutor, id: string, addressHash: string): Promise<void> {
  await db
    .update(link)
    .set({ failedAttempts: sql`greatest(${link.failedAttempts} - 1, 0)` })
    .where(eq(link.id, id));
  await db
    .update(linkAttempt)
    .set({ count: sql`greatest(${linkAttempt.count} - 1, 0)` })
    .where(and(eq(linkAttempt.linkId, id), eq(linkAttempt.addressHash, addressHash)));
}

export async function insertEvent(
  db: DbExecutor,
  row: {
    id: string;
    linkId: string;
    kind: (typeof LINK_EVENTS)[number];
    entryId: string | null;
    at: Date;
  },
): Promise<void> {
  await db.insert(linkEvent).values(row);
}

export async function hasDownloads(db: DbExecutor, linkId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: linkEvent.id })
    .from(linkEvent)
    .where(and(eq(linkEvent.linkId, linkId), eq(linkEvent.kind, "downloaded")))
    .limit(1);
  return row !== undefined;
}

/** Deletes tries, events and ended links (with their events) from before these times. */
export async function deleteOldLinkRecords(
  db: DbExecutor,
  before: { tries: Date; records: Date },
): Promise<{ tries: number; events: number; links: number }> {
  const tries = await db.delete(linkAttempt).where(lt(linkAttempt.windowStart, before.tries));
  const events = await db.delete(linkEvent).where(lt(linkEvent.at, before.records));
  const links = await db
    .delete(link)
    .where(or(lt(link.closedAt, before.records), lt(link.expiresAt, before.records)));
  const n = (r: { rowCount?: number | null }) => r.rowCount ?? 0;
  return { tries: n(tries), events: n(events), links: n(links) };
}
