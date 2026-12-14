import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { chat, media, message, suggestion, transcript, userLink } from "./schema";
import type { SuggestionRow } from "./suggestions";

/**
 * Data access for the two review queues (M5 phase 8, F13): pending
 * suggestions with their report, by section. A suggestion on a lift is
 * Maintenance, on a project Installation; one with no target goes by the
 * context of the group it came from (a private chat counts as Maintenance).
 */
export type Section = "maintenance" | "installation";

function inSection(section: Section) {
  return section === "maintenance"
    ? or(
        eq(suggestion.targetKind, "elevator"),
        and(
          eq(suggestion.targetKind, "none"),
          or(isNull(chat.context), eq(chat.context, "maintenance")),
        ),
      )
    : or(
        eq(suggestion.targetKind, "project"),
        and(eq(suggestion.targetKind, "none"), eq(chat.context, "installation")),
      );
}

/** The section a suggestion belongs to (see above). */
export function sectionOf(targetKind: string, chatContext: string | null): Section {
  if (targetKind === "elevator") return "maintenance";
  if (targetKind === "project") return "installation";
  return chatContext === "installation" ? "installation" : "maintenance";
}

export async function selectPendingInSection(tx: DbExecutor, section: Section, limit: number) {
  return tx
    .select({ suggestion, message, chatTitle: chat.title, chatKind: chat.kind })
    .from(suggestion)
    .innerJoin(message, eq(message.id, suggestion.messageId))
    .innerJoin(chat, eq(chat.id, message.chatId))
    .where(and(eq(suggestion.status, "pending"), inSection(section)))
    .orderBy(asc(message.sentAt), asc(suggestion.origin), asc(suggestion.position))
    .limit(limit);
}

export async function countPendingInSection(tx: DbExecutor, section: Section): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(suggestion)
    .innerJoin(message, eq(message.id, suggestion.messageId))
    .innerJoin(chat, eq(chat.id, message.chatId))
    .where(and(eq(suggestion.status, "pending"), inSection(section)));
  return row?.n ?? 0;
}

export async function selectTranscripts(tx: DbExecutor, messageIds: readonly string[]) {
  if (messageIds.length === 0) return [];
  return tx
    .select()
    .from(transcript)
    .where(inArray(transcript.messageId, [...messageIds]));
}

/**
 * The media of whole bursts, by root message id: a report's photos often
 * come as their own messages (an album, or photos sent just before or
 * after the words), which join the report's burst.
 */
export async function selectBurstMedia(tx: DbExecutor, rootIds: readonly string[]) {
  if (rootIds.length === 0) return [];
  const roots = [...rootIds];
  return tx
    .select({
      id: media.id,
      rootId: sql<string>`coalesce(${message.burstRootId}, ${message.id})`,
      kind: media.kind,
      fileId: media.fileId,
      status: media.status,
    })
    .from(media)
    .innerJoin(message, eq(message.id, media.messageId))
    .where(or(inArray(message.id, roots), inArray(message.burstRootId, roots)))
    .orderBy(asc(message.sentAt), asc(media.id));
}

/** The media of whole visits, by visit id (one query per visit, Max 2026-12-14). */
export async function selectVisitMedia(tx: DbExecutor, visitIds: readonly string[]) {
  if (visitIds.length === 0) return [];
  return tx
    .select({
      id: media.id,
      visitId: sql<string>`${message.visitId}`,
      kind: media.kind,
      fileId: media.fileId,
      status: media.status,
    })
    .from(media)
    .innerJoin(message, eq(message.id, media.messageId))
    .where(inArray(message.visitId, [...visitIds]))
    .orderBy(asc(message.sentAt), asc(media.id));
}

/** The latest Telegram name of each sender (live or ended link). */
export async function selectSenderNames(tx: DbExecutor, tgUserIds: readonly number[]) {
  if (tgUserIds.length === 0) return [];
  return tx
    .selectDistinctOn([userLink.tgUserId], { tgUserId: userLink.tgUserId, name: userLink.tgName })
    .from(userLink)
    .where(inArray(userLink.tgUserId, [...tgUserIds]))
    .orderBy(userLink.tgUserId, desc(userLink.linkedAt));
}

/** One suggestion, locked for a decision, with its report and chat. */
export async function lockSuggestion(tx: DbExecutor, id: string) {
  const [locked] = await tx.select().from(suggestion).where(eq(suggestion.id, id)).for("update");
  if (!locked) return undefined;
  const [row] = await tx
    .select({ message, chat })
    .from(message)
    .innerJoin(chat, eq(chat.id, message.chatId))
    .where(eq(message.id, locked.messageId));
  return row ? { suggestion: locked, ...row } : undefined;
}

export async function updateSuggestion(
  tx: DbExecutor,
  id: string,
  set: Partial<
    Pick<
      SuggestionRow,
      "status" | "decidedBy" | "decidedAt" | "rejectReason" | "appliedRef" | "proposal"
    >
  > & { version: number },
): Promise<void> {
  await tx.update(suggestion).set(set).where(eq(suggestion.id, id));
}
