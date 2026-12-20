import { and, count, desc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { chat, conversation, media, message, suggestion, transcript } from "./schema";

export type MessageRow = typeof message.$inferSelect;
export type ConversationRow = typeof conversation.$inferSelect;

/** A message's target: a lift, a project, or knowingly none ("general"). */
export type Target =
  | { kind: "elevator"; elevatorId: string }
  /** An installation report: the project, and its lift once known (bot v2, ADR-092). */
  | { kind: "project"; projectId: string; elevatorId?: string | null }
  | { kind: "none" };
export type TargetVia = "code" | "qr" | "picked" | "burst" | "reviewer" | "visit";

/** A target as message and suggestion columns (a project keeps its lift, ADR-092). */
export function targetColumns(target: Target) {
  return {
    targetKind: target.kind,
    elevatorId: target.kind === "none" ? null : (target.elevatorId ?? null),
    projectId: target.kind === "project" ? target.projectId : null,
  };
}

export function targetOf(row: MessageRow): Target | null {
  if (row.targetKind === "elevator" && row.elevatorId) {
    return { kind: "elevator", elevatorId: row.elevatorId };
  }
  if (row.targetKind === "project" && row.projectId) {
    return { kind: "project", projectId: row.projectId, elevatorId: row.elevatorId };
  }
  return row.targetKind === "none" ? { kind: "none" } : null;
}

/** Data access for telegram.message, media and conversation; only the telegram services call it. */
export async function selectLastMessage(
  tx: DbExecutor,
  chatId: string,
  tgUserId: number,
): Promise<MessageRow | undefined> {
  const [row] = await tx
    .select()
    .from(message)
    .where(and(eq(message.chatId, chatId), eq(message.tgUserId, tgUserId)))
    .orderBy(desc(message.sentAt), desc(message.tgMessageId))
    .limit(1);
  return row;
}

/**
 * Serializes the bot's replies to one sender in one chat until the
 * transaction ends (the understand job, even with no question open yet).
 */
export async function lockSender(tx: DbExecutor, chatId: string, tgUserId: number): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`telegram:${chatId}:${tgUserId}`}, 0))`,
  );
}

export async function selectMessage(tx: DbExecutor, id: string): Promise<MessageRow | undefined> {
  const [row] = await tx.select().from(message).where(eq(message.id, id));
  return row;
}

export async function insertMessage(
  tx: DbExecutor,
  row: {
    id: string;
    chatId: string;
    tgMessageId: number;
    tgUserId: number;
    userId: string;
    mediaGroupId: string | null;
    kind: string;
    text: string | null;
    sentAt: Date;
    burstRootId: string | null;
    target: Target | null;
    via: TargetVia | null;
    /** Typed words answering "which lift?": never structured into a note (ADR-087). */
    answersQuestion?: boolean;
    /** Forwarded from someone else: replies use the sender's own language. */
    forwarded?: boolean;
  },
): Promise<boolean> {
  const { target, via, ...rest } = row;
  const rows = await tx
    .insert(message)
    .values({
      ...rest,
      ...(target ? targetColumns(target) : {}),
      targetVia: target ? via : null,
      status: target ? "ready" : "awaiting_target",
    })
    .onConflictDoNothing()
    .returning({ id: message.id });
  return rows.length === 1;
}

/** A file of a message; the same Telegram file sent again is kept once. */
export async function insertMedia(
  tx: DbExecutor,
  row: {
    id: string;
    messageId: string;
    tgFileId: string;
    tgFileUniqueId: string;
    kind: string;
    sizeBytes: number | null;
  },
): Promise<boolean> {
  const rows = await tx.insert(media).values(row).onConflictDoNothing().returning({ id: media.id });
  return rows.length === 1;
}

/**
 * Sets the target of a burst still waiting for one: its root (by `via`) and
 * its members (by "burst"). Answers how many messages it set.
 */
export async function setBurstTarget(
  tx: DbExecutor,
  rootId: string,
  target: Target,
  via: TargetVia,
): Promise<string[]> {
  // With no lift, nothing typed in the burst picked one: every word is the report for the
  // office (Max 2026-12-20: "Trebuie de inlocuit ambele" sent while "which lift?" was open).
  const set = {
    ...targetColumns(target),
    status: "ready",
    ...(target.kind === "none" ? { answersQuestion: false } : {}),
  };
  const root = await tx
    .update(message)
    .set({ ...set, targetVia: via })
    .where(and(eq(message.id, rootId), eq(message.status, "awaiting_target")))
    .returning({ id: message.id });
  const members = await tx
    .update(message)
    .set({ ...set, targetVia: "burst" })
    .where(and(eq(message.burstRootId, rootId), eq(message.status, "awaiting_target")))
    .returning({ id: message.id });
  return [...root, ...members].map((r) => r.id);
}

/**
 * An installation report's lift, once its project is known (bot v2, ADR-092):
 * the burst's messages on that project, and their suggestions still waiting
 * for the office, take it. Returns the messages changed.
 */
export async function setBurstLift(
  tx: DbExecutor,
  rootId: string,
  projectId: string,
  elevatorId: string,
): Promise<string[]> {
  const rows = await tx
    .update(message)
    .set({ elevatorId })
    .where(
      and(
        or(eq(message.id, rootId), eq(message.burstRootId, rootId)),
        eq(message.targetKind, "project"),
        eq(message.projectId, projectId),
      ),
    )
    .returning({ id: message.id });
  const ids = rows.map((r) => r.id);
  if (ids.length > 0) {
    await tx
      .update(suggestion)
      .set({ elevatorId })
      .where(
        and(
          inArray(suggestion.messageId, ids),
          eq(suggestion.targetKind, "project"),
          eq(suggestion.projectId, projectId),
          eq(suggestion.status, "pending"),
        ),
      );
  }
  return ids;
}

export async function lockConversation(
  tx: DbExecutor,
  chatId: string,
  tgUserId: number,
): Promise<ConversationRow | undefined> {
  const [row] = await tx
    .select()
    .from(conversation)
    .where(
      and(
        eq(conversation.chatId, chatId),
        eq(conversation.tgUserId, tgUserId),
        isNull(conversation.closedAt),
      ),
    )
    .for("update");
  return row;
}

/** Opens (or replaces) the open question to one sender in one chat. */
export async function saveConversation(
  tx: DbExecutor,
  row: {
    chatId: string;
    tgUserId: number;
    step: "pick" | "search" | "detail";
    rootMessageId: string;
    options: unknown;
    promptOutboundId: string;
    expiresAt: Date;
    at: Date;
  },
): Promise<void> {
  const { at, ...values } = row;
  const set = { ...values, closedAt: null, updatedAt: at };
  await tx
    .insert(conversation)
    .values(set)
    .onConflictDoUpdate({ target: [conversation.chatId, conversation.tgUserId], set });
}

export async function closeConversation(
  tx: DbExecutor,
  chatId: string,
  tgUserId: number,
  at: Date,
): Promise<void> {
  await tx
    .update(conversation)
    .set({ closedAt: at, updatedAt: at })
    .where(and(eq(conversation.chatId, chatId), eq(conversation.tgUserId, tgUserId)));
}

export type MediaRow = typeof media.$inferSelect;

/** A file with its message's chat, sender and Telegram ids (the fetch job). */
export async function selectMediaForFetch(
  tx: DbExecutor,
  mediaId: string,
): Promise<{ media: MediaRow; message: MessageRow } | undefined> {
  const [row] = await tx
    .select({ media, message })
    .from(media)
    .innerJoin(message, eq(message.id, media.messageId))
    .where(eq(media.id, mediaId));
  return row;
}

export async function lockMedia(tx: DbExecutor, mediaId: string): Promise<MediaRow | undefined> {
  const [row] = await tx.select().from(media).where(eq(media.id, mediaId)).for("update");
  return row;
}

export async function setMediaStatus(
  tx: DbExecutor,
  mediaId: string,
  status: "stored" | "too_large" | "failed",
  fileId: string | null = null,
): Promise<void> {
  await tx
    .update(media)
    .set({ status, ...(fileId ? { fileId } : {}) })
    .where(eq(media.id, mediaId));
}

/** A message's own id, by its Telegram chat and message ids. */
export async function selectMessageIdByTg(
  tx: DbExecutor,
  tgChatId: number,
  tgMessageId: number,
): Promise<string | undefined> {
  const [row] = await tx
    .select({ id: message.id })
    .from(message)
    .innerJoin(chat, eq(chat.id, message.chatId))
    .where(and(eq(chat.tgChatId, tgChatId), eq(message.tgMessageId, tgMessageId)));
  return row?.id;
}

/**
 * Voice or audio reports still waiting for their lift that were never heard
 * (no transcript) since `before`: the sweep lets the bot ask about them anyway.
 */
export async function selectUnheardVoices(
  tx: DbExecutor,
  window: { before: Date; after: Date; limit: number },
): Promise<{ id: string }[]> {
  return tx
    .select({ id: message.id })
    .from(message)
    .leftJoin(transcript, eq(transcript.messageId, message.id))
    .where(
      and(
        sql`${message.kind} IN ('voice','audio')`,
        eq(message.status, "awaiting_target"),
        sql`${message.createdAt} < ${window.before}`,
        gte(message.createdAt, window.after),
        isNull(transcript.messageId),
      ),
    )
    .limit(window.limit);
}

/**
 * The lifts a person reported on since a moment, latest first (bot v2
 * `/mylifts`: assigned lifts plus those reported on in the last 30 days).
 */
export async function selectReportedElevatorIds(
  tx: DbExecutor,
  userId: string,
  since: Date,
  limit: number,
): Promise<string[]> {
  const rows = await tx
    .select({ elevatorId: message.elevatorId, last: sql<Date>`max(${message.sentAt})` })
    .from(message)
    .where(
      and(
        eq(message.userId, userId),
        gte(message.sentAt, since),
        eq(message.targetKind, "elevator"),
        sql`${message.elevatorId} IS NOT NULL`,
      ),
    )
    .groupBy(message.elevatorId)
    .orderBy(desc(sql`max(${message.sentAt})`))
    .limit(limit);
  return rows.flatMap((r) => (r.elevatorId ? [r.elevatorId] : []));
}
