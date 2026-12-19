import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";

import { type DbExecutor, postgresError } from "@/platform/db/transaction";

import { media, message, outbound, suggestion, visit } from "./schema";

export type VisitRow = typeof visit.$inferSelect;

/** Why a technician closed a visit (CRM revision 2 T2, Max 2026-12-15); a rescue closes itself. */
/** ADR-088's reasons: still accepted from older cards and reminders. */
export const CLOSE_REASONS = ["done", "needs_parts", "will_return", "other"] as const;
/** Bot v2 (ADR-091): a visit closes with the lift's state. */
export const CLOSE_STATES = ["in_service", "out_of_service"] as const;
export type CloseState = (typeof CLOSE_STATES)[number];
export type CloseReason = (typeof CLOSE_REASONS)[number] | CloseState | "rescue";

/** Data access for telegram.visit (Max 2026-12-14); only the telegram services call it. */
export async function lockOpenVisit(
  tx: DbExecutor,
  chatId: string,
  elevatorId: string,
): Promise<VisitRow | undefined> {
  const [row] = await tx
    .select()
    .from(visit)
    .where(and(eq(visit.chatId, chatId), eq(visit.elevatorId, elevatorId), isNull(visit.closedAt)))
    .for("update");
  return row;
}

export async function lockVisit(tx: DbExecutor, id: string): Promise<VisitRow | undefined> {
  const [row] = await tx.select().from(visit).where(eq(visit.id, id)).for("update");
  return row;
}

/**
 * Locks reports in id order, before their visit: the one lock order is
 * message, then visit (structuring and office decisions lock a report, then
 * refresh its card).
 */
export async function lockMessages(tx: DbExecutor, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await tx
    .select({ id: message.id })
    .from(message)
    .where(inArray(message.id, [...ids]))
    .orderBy(asc(message.id))
    .for("update");
}

/** Serialises the sends of one visit's card until the transaction ends (no row lock). */
export async function lockCardSend(tx: DbExecutor, visitId: string): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext('telegram.visit_card'), hashtext(${visitId}))`,
  );
}

export async function selectVisit(tx: DbExecutor, id: string): Promise<VisitRow | undefined> {
  const [row] = await tx.select().from(visit).where(eq(visit.id, id));
  return row;
}

/** Opens a visit; undefined when another one opened first (the open-visit index). */
export async function insertVisit(
  tx: DbExecutor,
  row: {
    id: string;
    chatId: string;
    elevatorId: string;
    day: string;
    openedBy: string;
    at: Date;
  },
): Promise<VisitRow | undefined> {
  const [inserted] = await tx
    .insert(visit)
    .values({
      id: row.id,
      chatId: row.chatId,
      elevatorId: row.elevatorId,
      day: row.day,
      openedBy: row.openedBy,
      openedAt: row.at,
      lastReportAt: row.at,
    })
    .onConflictDoNothing()
    .returning();
  return inserted;
}

export async function closeVisitRow(
  tx: DbExecutor,
  id: string,
  close: { at: Date; by: string | null; reason: CloseReason | "day_end" | "auto" },
): Promise<void> {
  await tx
    .update(visit)
    .set({ closedAt: close.at, closedBy: close.by, closeReason: close.reason })
    .where(and(eq(visit.id, id), isNull(visit.closedAt)));
}

/**
 * Opens a closed visit again (the card's Reopen visit); false when the chat
 * has another open visit on the lift meanwhile (visit_open_uq). A savepoint
 * keeps the caller's transaction usable after that refusal.
 */
export async function reopenVisitRow(tx: DbExecutor, id: string, at: Date): Promise<boolean> {
  try {
    const rows = await tx.transaction((sp) =>
      sp
        .update(visit)
        // Reopened counts as just reminded: the next reminder is 30 minutes away.
        // A reopened visit is cleaned again when it closes again (bot v2).
        .set({
          closedAt: null,
          closedBy: null,
          closeReason: null,
          remindedAt: at,
          chatCleanedAt: null,
        })
        .where(and(eq(visit.id, id), isNotNull(visit.closedAt)))
        .returning({ id: visit.id }),
    );
    return rows.length > 0;
  } catch (error) {
    const pg = postgresError(error);
    if (pg?.code === "23505" && pg.constraint === "visit_open_uq") return false;
    throw error;
  }
}

export async function touchVisit(tx: DbExecutor, id: string, at: Date): Promise<void> {
  await tx
    .update(visit)
    .set({ lastReportAt: sql`greatest(${visit.lastReportAt}, ${at.toISOString()}::timestamptz)` })
    .where(eq(visit.id, id));
}

/** Puts lift reports into a visit (only ones on that lift that have none yet). */
export async function setMessagesVisit(
  tx: DbExecutor,
  messageIds: readonly string[],
  visitRow: { id: string; elevatorId: string },
): Promise<void> {
  if (messageIds.length === 0) return;
  await tx
    .update(message)
    .set({ visitId: visitRow.id })
    .where(
      and(
        inArray(message.id, [...messageIds]),
        eq(message.targetKind, "elevator"),
        eq(message.elevatorId, visitRow.elevatorId),
        isNull(message.visitId),
      ),
    );
}

/** The next card refresh's number. */
export async function bumpCardVersion(tx: DbExecutor, id: string): Promise<number> {
  const [row] = await tx
    .update(visit)
    .set({ cardVersion: sql`${visit.cardVersion} + 1` })
    .where(eq(visit.id, id))
    .returning({ version: visit.cardVersion });
  return row?.version ?? 0;
}

export async function setCardSent(
  tx: DbExecutor,
  id: string,
  sent: { tgMessageId: number; version: number },
): Promise<void> {
  await tx
    .update(visit)
    .set({
      cardTgMessageId: sent.tgMessageId,
      cardSentVersion: sql`greatest(${visit.cardSentVersion}, ${sent.version})`,
    })
    .where(eq(visit.id, id));
}

/** Whether this person already has a report in the visit. */
export async function hasSenderInVisit(
  tx: DbExecutor,
  visitId: string,
  userId: string,
): Promise<boolean> {
  const rows = await tx
    .select({ id: message.id })
    .from(message)
    .where(and(eq(message.visitId, visitId), eq(message.userId, userId)))
    .limit(1);
  return rows.length > 0;
}

/**
 * The open visit of today in a chat that the sender reported in most
 * recently (bot v2: a message naming no lift joins it, ADR-091).
 */
export async function selectSenderOpenVisit(
  tx: DbExecutor,
  chatId: string,
  tgUserId: number,
  day: string,
): Promise<VisitRow | undefined> {
  const [row] = await tx
    .select({ visit, last: sql<Date>`max(${message.sentAt})` })
    .from(visit)
    .innerJoin(message, eq(message.visitId, visit.id))
    .where(
      and(
        eq(visit.chatId, chatId),
        isNull(visit.closedAt),
        eq(visit.day, day),
        eq(message.tgUserId, tgUserId),
      ),
    )
    .groupBy(visit.id)
    .orderBy(desc(sql`max(${message.sentAt})`))
    .limit(1);
  return row?.visit;
}

/** A visit's reports, oldest first. */
export async function selectVisitMessages(tx: DbExecutor, visitIds: readonly string[]) {
  if (visitIds.length === 0) return [];
  return tx
    .select()
    .from(message)
    .where(inArray(message.visitId, [...visitIds]))
    .orderBy(asc(message.sentAt), asc(message.tgMessageId));
}

/** The latest report (one person's, if given) in a visit: where card buttons attach. */
export async function selectLatestInVisit(
  tx: DbExecutor,
  visitId: string,
  tgUserId?: number,
): Promise<typeof message.$inferSelect | undefined> {
  const [row] = await tx
    .select()
    .from(message)
    .where(
      and(
        eq(message.visitId, visitId),
        ...(tgUserId === undefined ? [] : [eq(message.tgUserId, tgUserId)]),
      ),
    )
    .orderBy(desc(message.sentAt), desc(message.tgMessageId))
    .limit(1);
  return row;
}

/**
 * The visits a person reported in since a day, newest first, at most `limit`
 * (for /problems: one row per visit, the caller keeps a lift's latest).
 */
export async function selectRecentVisitsOf(
  tx: DbExecutor,
  tgUserId: number,
  sinceDay: string,
  limit: number,
): Promise<VisitRow[]> {
  const rows = await tx
    .selectDistinct({ visit })
    .from(visit)
    .innerJoin(message, eq(message.visitId, visit.id))
    .where(and(eq(message.tgUserId, tgUserId), gte(visit.day, sinceDay)))
    .orderBy(desc(visit.day), desc(visit.openedAt), asc(visit.id))
    .limit(limit);
  return rows.map((r) => r.visit);
}

/** A visit's suggestions, except those a later one replaced, oldest first. */
export async function selectVisitSuggestions(tx: DbExecutor, visitId: string) {
  return tx
    .select({ suggestion })
    .from(suggestion)
    .innerJoin(message, eq(message.id, suggestion.messageId))
    .where(and(eq(message.visitId, visitId), ne(suggestion.status, "superseded")))
    .orderBy(asc(suggestion.createdAt), asc(suggestion.origin), asc(suggestion.position))
    .then((rows) => rows.map((r) => r.suggestion));
}

/** How many photos and videos a visit's reports carry. */
export async function countVisitPhotos(tx: DbExecutor, visitId: string): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(media)
    .innerJoin(message, eq(message.id, media.messageId))
    .where(and(eq(message.visitId, visitId), inArray(media.kind, ["photo", "video"])));
  return row?.n ?? 0;
}

/**
 * Open visits whose newest photo or video was sent inside the window and
 * that have no words yet: no text (other than an answer to "which lift?")
 * and no voice note (CRM revision 2 T1: media needs words). One row per
 * visit, with its newest picture to reply to.
 */
export async function selectWordlessVisits(
  tx: DbExecutor,
  window: { sentBefore: Date; sentAfter: Date; limit: number; visitId?: string },
): Promise<{ visitId: string; messageId: string; tgMessageId: number; userId: string }[]> {
  const rows = await tx.execute<{
    visit_id: string;
    message_id: string;
    tg_message_id: string;
    user_id: string;
  }>(sql`
    SELECT * FROM (
    SELECT DISTINCT ON (m.visit_id) m.visit_id, m.id AS message_id, m.tg_message_id, m.user_id,
      m.sent_at
    FROM ${message} m
    JOIN ${visit} v ON v.id = m.visit_id AND v.closed_at IS NULL
    WHERE m.kind IN ('photo', 'video', 'document')
      ${window.visitId ? sql`AND m.visit_id = ${window.visitId}` : sql``}
      AND m.sent_at < ${window.sentBefore}
      AND m.sent_at >= ${window.sentAfter}
      AND NOT EXISTS (
        SELECT 1 FROM ${message} w
        WHERE w.visit_id = m.visit_id
          AND (w.kind IN ('voice', 'audio')
            -- a lift's code alone ("BO 1234 P 2") opens the visit but says nothing
            OR (NOT w.answers_question
              AND length(trim(regexp_replace(coalesce(w.text, ''),
                '\\m[a-z]{2}[\\s./-]*[0-9]{4,6}[\\s./-]*[pcfetx][\\s./-]*[0-9]{1,3}\\M', '', 'gi'))) > 2))
      )
    ORDER BY m.visit_id, m.sent_at DESC
    ) newest
    -- the newest first, so visits already asked never crowd out new ones
    ORDER BY newest.sent_at DESC
    LIMIT ${window.limit}`);
  return rows.rows.map((r) => ({
    visitId: r.visit_id,
    messageId: r.message_id,
    tgMessageId: Number(r.tg_message_id),
    userId: r.user_id,
  }));
}

/**
 * Open visits due a "still open" reminder (CRM revision 2 T2): opened before
 * `openedBefore` and not reminded since `remindedBefore`. Oldest first.
 */
export async function selectVisitsToRemind(
  tx: DbExecutor,
  window: { openedBefore: Date; remindedBefore: Date; limit: number },
): Promise<VisitRow[]> {
  return tx
    .select()
    .from(visit)
    .where(
      and(
        isNull(visit.closedAt),
        lt(visit.openedAt, window.openedBefore),
        or(isNull(visit.remindedAt), lt(visit.remindedAt, window.remindedBefore)),
      ),
    )
    .orderBy(asc(visit.openedAt))
    .limit(window.limit);
}

export async function markVisitReminded(tx: DbExecutor, id: string, at: Date): Promise<void> {
  await tx.update(visit).set({ remindedAt: at }).where(eq(visit.id, id));
}

/** Open visits of a Chisinau day or earlier, oldest first (bot v2: closed at 20:00). */
export async function selectOpenVisitsUpTo(
  tx: DbExecutor,
  day: string,
  limit: number,
): Promise<VisitRow[]> {
  return tx
    .select()
    .from(visit)
    .where(and(isNull(visit.closedAt), lte(visit.day, day)))
    .orderBy(asc(visit.openedAt))
    .limit(limit);
}

/** Closed visits whose chat is not cleaned yet, closed since a moment (bot v2). */
export async function selectVisitsToClean(
  tx: DbExecutor,
  window: { closedSince: Date; closedBefore: Date; limit: number },
): Promise<VisitRow[]> {
  return tx
    .select()
    .from(visit)
    .where(
      and(
        isNotNull(visit.closedAt),
        isNull(visit.chatCleanedAt),
        gte(visit.closedAt, window.closedSince),
        lt(visit.closedAt, window.closedBefore),
      ),
    )
    .orderBy(asc(visit.closedAt))
    .limit(window.limit);
}

export async function markVisitCleaned(tx: DbExecutor, id: string, at: Date): Promise<void> {
  await tx.update(visit).set({ chatCleanedAt: at }).where(eq(visit.id, id));
}

/** Whether any file of these messages is still on its way into the CRM. */
export async function hasUnsettledMedia(
  tx: DbExecutor,
  messageIds: readonly string[],
): Promise<boolean> {
  if (messageIds.length === 0) return false;
  const [row] = await tx
    .select({ id: media.id })
    .from(media)
    .where(and(inArray(media.messageId, [...messageIds]), eq(media.status, "pending")))
    .limit(1);
  return row !== undefined;
}

/**
 * The bot's own sent messages answering these reports in one chat (questions,
 * confirmations), never a live card.
 */
export async function selectBotRepliesTo(
  tx: DbExecutor,
  tgChatId: number,
  tgMessageIds: readonly number[],
): Promise<{ tgMessageId: number; sentAt: Date }[]> {
  if (tgMessageIds.length === 0) return [];
  const rows = await tx
    .select({ tgMessageId: outbound.tgMessageId, sentAt: outbound.sentAt })
    .from(outbound)
    .where(
      and(
        eq(outbound.tgChatId, tgChatId),
        inArray(outbound.replyTo, [...tgMessageIds]),
        isNull(outbound.visitId),
        isNotNull(outbound.tgMessageId),
        isNotNull(outbound.sentAt),
      ),
    );
  return rows.flatMap((r) =>
    r.tgMessageId !== null && r.sentAt !== null
      ? [{ tgMessageId: r.tgMessageId, sentAt: r.sentAt }]
      : [],
  );
}

/** Whether a bot reply to these reports is still waiting to be sent. */
export async function hasUnsentRepliesTo(
  tx: DbExecutor,
  tgChatId: number,
  tgMessageIds: readonly number[],
): Promise<boolean> {
  if (tgMessageIds.length === 0) return false;
  const [row] = await tx
    .select({ id: outbound.id })
    .from(outbound)
    .where(
      and(
        eq(outbound.tgChatId, tgChatId),
        inArray(outbound.replyTo, [...tgMessageIds]),
        isNull(outbound.sentAt),
        isNull(outbound.failedAt),
      ),
    )
    .limit(1);
  return row !== undefined;
}
