import { and, count, eq, gt, inArray, lt, lte, max, ne, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import type { InlineKeyboard } from "../ports";
import { notice } from "./schema";

/** Data access for notices to a person's private chat (ADR-097). */

const SWEEP_LIMIT = 500;

export type NoticeState = "held" | "sent" | "folded" | "summarized" | "dropped";

export interface NoticeRow {
  id: string;
  userId: string;
  tgChatId: number;
  text: string;
  keyboard: InlineKeyboard | null;
  permission: string;
  category: string;
  state: NoticeState;
  sendAfter: Date | null;
}

/** Inserts a notice once; false when its id was already recorded. */
export async function insertNotice(
  db: DbExecutor,
  row: Omit<NoticeRow, "keyboard"> & { keyboard?: InlineKeyboard; at: Date },
): Promise<boolean> {
  const inserted = await db
    .insert(notice)
    .values({
      id: row.id,
      userId: row.userId,
      tgChatId: row.tgChatId,
      text: row.text,
      keyboard: row.keyboard ?? null,
      permission: row.permission,
      category: row.category,
      state: row.state,
      sendAfter: row.sendAfter,
      createdAt: row.at,
      updatedAt: row.at,
    })
    .onConflictDoNothing()
    .returning({ id: notice.id });
  return inserted.length === 1;
}

export async function setNoticeState(
  db: DbExecutor,
  id: string,
  state: NoticeState,
  at: Date,
  sendAfter: Date | null = null,
): Promise<void> {
  await db.update(notice).set({ state, sendAfter, updatedAt: at }).where(eq(notice.id, id));
}

/** Notices queued to the person since `since` (the burst window). */
export async function countSentSince(db: DbExecutor, userId: string, since: Date): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(notice)
    .where(and(eq(notice.userId, userId), eq(notice.state, "sent"), gt(notice.updatedAt, since)));
  return Number(row?.n ?? 0);
}

/** Held notices whose quiet hours are over, oldest first, locked for this sweep. */
export async function lockDueHeld(db: DbExecutor, now: Date, limit: number): Promise<NoticeRow[]> {
  const rows = await db
    .select()
    .from(notice)
    .where(and(eq(notice.state, "held"), lte(notice.sendAfter, now)))
    .orderBy(notice.sendAfter, notice.createdAt)
    .limit(limit)
    .for("update", { skipLocked: true });
  return rows.map(toRow);
}

/** People with folded notices and no new fold since `quietSince` (their burst is over). */
export async function selectFoldedPeople(db: DbExecutor, quietSince: Date): Promise<string[]> {
  const rows = await db
    .select({ userId: notice.userId })
    .from(notice)
    .where(eq(notice.state, "folded"))
    .groupBy(notice.userId)
    .having(lt(max(notice.updatedAt), quietSince))
    .limit(SWEEP_LIMIT);
  return rows.map((r) => r.userId);
}

/**
 * Moves a person's folded notices from before `before` to `state`
 * (summarized or dropped); returns how many. Call it under the person's lock.
 */
export async function settleFolded(
  db: DbExecutor,
  userId: string,
  before: Date,
  state: "summarized" | "dropped",
  at: Date,
): Promise<number> {
  const rows = await db
    .update(notice)
    .set({ state, updatedAt: at })
    .where(and(eq(notice.userId, userId), eq(notice.state, "folded"), lt(notice.updatedAt, before)))
    .returning({ id: notice.id });
  return rows.length;
}

/** Deletes up to `limit` settled notices last changed before `before` (held ones stay until sent). */
export async function deleteOldNotices(
  db: DbExecutor,
  before: Date,
  limit: number,
): Promise<number> {
  const old = db
    .select({ id: notice.id })
    .from(notice)
    .where(and(ne(notice.state, "held"), lt(notice.updatedAt, before)))
    .limit(limit);
  const rows = await db.delete(notice).where(inArray(notice.id, old)).returning({ id: notice.id });
  return rows.length;
}

/** For tests and the user's own view: a person's notices by state. */
export async function selectNotices(db: DbExecutor, userId: string, states?: NoticeState[]) {
  const rows = await db
    .select()
    .from(notice)
    .where(and(eq(notice.userId, userId), states ? inArray(notice.state, states) : sql`true`))
    .orderBy(notice.createdAt)
    .limit(SWEEP_LIMIT);
  return rows.map(toRow);
}

function toRow(r: typeof notice.$inferSelect): NoticeRow {
  return {
    id: r.id,
    userId: r.userId,
    tgChatId: r.tgChatId,
    text: r.text,
    keyboard: (r.keyboard as InlineKeyboard | null) ?? null,
    permission: r.permission,
    category: r.category,
    state: r.state as NoticeState,
    sendAfter: r.sendAfter,
  };
}
