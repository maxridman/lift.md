import { and, count, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { notification } from "./schema";

/** Data access for in-app notifications. Services authorize first. */

export async function insertNotifications(
  db: DbExecutor,
  rows: (typeof notification.$inferInsert)[],
): Promise<void> {
  if (rows.length > 0) await db.insert(notification).values(rows);
}

/** Newest first; only unread ones for the bell; `before` pages on (created_at, id). */
export async function selectInbox(
  db: DbExecutor,
  userId: string,
  limit: number,
  options: { unreadOnly?: boolean; before?: { at: Date; id: string } } = {},
) {
  return db
    .select({
      id: notification.id,
      template: notification.template,
      data: notification.data,
      createdAt: notification.createdAt,
      readAt: notification.readAt,
    })
    .from(notification)
    .where(
      and(
        eq(notification.userId, userId),
        options.unreadOnly ? isNull(notification.readAt) : undefined,
        options.before
          ? or(
              lt(notification.createdAt, options.before.at),
              and(
                eq(notification.createdAt, options.before.at),
                lt(notification.id, options.before.id),
              ),
            )
          : undefined,
      ),
    )
    .orderBy(desc(notification.createdAt), desc(notification.id))
    .limit(limit);
}

export async function countUnread(db: DbExecutor, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(notification)
    .where(and(eq(notification.userId, userId), isNull(notification.readAt)));
  return Number(row?.n ?? 0);
}

/** Marks the user's own rows read: all unread, or the listed ones. */
export async function markRead(
  db: DbExecutor,
  userId: string,
  at: Date,
  ids?: readonly string[],
): Promise<number> {
  if (ids && ids.length === 0) return 0;
  const rows = await db
    .update(notification)
    .set({ readAt: at })
    .where(
      and(
        eq(notification.userId, userId),
        isNull(notification.readAt),
        ids ? inArray(notification.id, [...ids]) : sql`true`,
      ),
    )
    .returning({ id: notification.id });
  return rows.length;
}
