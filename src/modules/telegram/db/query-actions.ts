import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { chat, message, outbound, queryQuestion, queryTask, suggestion } from "./schema";

/**
 * Data access for the query card actions (CRM revision 2 T3, ADR-090): Ask,
 * Make Task, Close and Archive, and installation problems that block a
 * project's launch. A card is a visit (all its reports) or one report.
 */
export interface CardRef {
  messageId: string;
  visitId: string | null;
}

/** A card's anchor report with its chat, locked so two office actions on it queue up. */
export async function lockCardMessage(tx: DbExecutor, messageId: string) {
  // Lock the report alone (a schema-qualified FOR UPDATE OF is refused), then read its chat.
  const [locked] = await tx
    .select({ id: message.id })
    .from(message)
    .where(eq(message.id, messageId))
    // NO KEY UPDATE: card actions queue up, FK checks of new rows don't wait.
    .for("no key update");
  if (!locked) return undefined;
  const [row] = await tx
    .select({ message, chat })
    .from(message)
    .innerJoin(chat, eq(chat.id, message.chatId))
    .where(eq(message.id, messageId));
  return row;
}

function ofCard(card: CardRef) {
  return card.visitId ? eq(message.visitId, card.visitId) : eq(message.id, card.messageId);
}

/** The card's pending suggestions, locked (Close and Archive takes them all). */
export async function lockPendingOfCard(tx: DbExecutor, card: CardRef) {
  const ids = await tx
    .select({ id: suggestion.id })
    .from(suggestion)
    .innerJoin(message, eq(message.id, suggestion.messageId))
    .where(and(ofCard(card), eq(suggestion.status, "pending")));
  if (ids.length === 0) return [];
  return tx
    .select()
    .from(suggestion)
    .where(
      and(
        inArray(
          suggestion.id,
          ids.map((r) => r.id),
        ),
        eq(suggestion.status, "pending"),
      ),
    )
    .orderBy(asc(suggestion.messageId), asc(suggestion.position), asc(suggestion.id))
    .for("update");
}

export async function archiveSuggestions(
  tx: DbExecutor,
  card: CardRef,
  ids: readonly string[],
  by: string,
  at: Date,
): Promise<void> {
  if (ids.length === 0) return;
  await tx
    .update(suggestion)
    .set({
      status: "archived",
      decidedBy: by,
      decidedAt: at,
      version: sql`${suggestion.version} + 1`,
    })
    .where(inArray(suggestion.id, [...ids]));
  // Closing the card also clears every launch blocker it held, confirmed ones too.
  const held = await tx
    .select({ id: suggestion.id })
    .from(suggestion)
    .innerJoin(message, eq(message.id, suggestion.messageId))
    .where(
      and(ofCard(card), eq(suggestion.blocksLaunch, true), isNull(suggestion.blockerSolvedAt)),
    );
  if (held.length === 0) return;
  await tx
    .update(suggestion)
    .set({ blockerSolvedAt: at, blockerSolvedBy: by })
    .where(
      and(
        inArray(
          suggestion.id,
          held.map((r) => r.id),
        ),
        isNull(suggestion.blockerSolvedAt),
      ),
    );
}

export async function insertQuestion(
  tx: DbExecutor,
  row: typeof queryQuestion.$inferInsert,
): Promise<void> {
  await tx.insert(queryQuestion).values(row);
}

export async function insertQueryTask(
  tx: DbExecutor,
  row: typeof queryTask.$inferInsert,
): Promise<void> {
  await tx.insert(queryTask).values(row);
}

function cardsWhere(
  table: typeof queryQuestion | typeof queryTask,
  visitIds: readonly string[],
  messageIds: readonly string[],
) {
  const parts = [
    visitIds.length > 0 ? inArray(table.visitId, [...visitIds]) : undefined,
    messageIds.length > 0
      ? and(isNull(table.visitId), inArray(table.messageId, [...messageIds]))
      : undefined,
  ].filter((p) => p !== undefined);
  return parts.length > 0 ? or(...parts) : undefined;
}

/** The questions asked on these cards, oldest first. */
export async function selectCardQuestions(
  tx: DbExecutor,
  visitIds: readonly string[],
  messageIds: readonly string[],
) {
  const where = cardsWhere(queryQuestion, visitIds, messageIds);
  if (!where) return [];
  return tx
    .select()
    .from(queryQuestion)
    .where(where)
    .orderBy(asc(queryQuestion.createdAt), asc(queryQuestion.id))
    .limit(500);
}

export async function selectCardTasks(
  tx: DbExecutor,
  visitIds: readonly string[],
  messageIds: readonly string[],
) {
  const where = cardsWhere(queryTask, visitIds, messageIds);
  if (!where) return [];
  return tx
    .select()
    .from(queryTask)
    .where(where)
    .orderBy(asc(queryTask.createdAt), asc(queryTask.taskId))
    .limit(500);
}

/**
 * The question a private-chat reply answers: the reply points at the bot
 * message that carried it, in the same chat.
 */
export async function lockQuestionByReply(tx: DbExecutor, tgChatId: number, tgMessageId: number) {
  const [found] = await tx
    .select({ id: queryQuestion.id })
    .from(queryQuestion)
    .innerJoin(outbound, eq(outbound.id, queryQuestion.outboundId))
    .where(and(eq(outbound.tgChatId, tgChatId), eq(outbound.tgMessageId, tgMessageId)));
  if (!found) return undefined;
  // Lock the question alone (a schema-qualified FOR UPDATE OF is refused).
  const [row] = await tx
    .select()
    .from(queryQuestion)
    .where(eq(queryQuestion.id, found.id))
    .for("update");
  return row;
}

export async function answerQuestion(
  tx: DbExecutor,
  id: string,
  answer: string,
  at: Date,
): Promise<void> {
  await tx
    .update(queryQuestion)
    .set({ answer, answeredAt: at })
    .where(and(eq(queryQuestion.id, id), isNull(queryQuestion.answeredAt)));
}

/** A report's problems the launch question is about: pending parts and notes on a project. */
export async function lockLaunchQuestionItems(tx: DbExecutor, messageId: string) {
  return (
    tx
      .select()
      .from(suggestion)
      .where(
        and(
          eq(suggestion.messageId, messageId),
          eq(suggestion.targetKind, "project"),
          inArray(suggestion.kind, ["part", "other"]),
          inArray(suggestion.status, ["pending", "confirmed"]),
          isNull(suggestion.blockerSolvedAt),
        ),
      )
      // Same lock order as lockPendingOfCard.
      .orderBy(asc(suggestion.messageId), asc(suggestion.position), asc(suggestion.id))
      .for("update")
  );
}

export async function setBlocksLaunch(
  tx: DbExecutor,
  ids: readonly string[],
  blocks: boolean,
): Promise<void> {
  if (ids.length === 0) return;
  await tx
    .update(suggestion)
    .set({ blocksLaunch: blocks })
    .where(and(inArray(suggestion.id, [...ids]), isNull(suggestion.blockerSolvedAt)));
}

/** A project's open launch blockers, newest first, with the report's words. */
export async function selectOpenBlockers(tx: DbExecutor, projectId: string, limit: number) {
  return tx
    .select({
      id: suggestion.id,
      kind: suggestion.kind,
      proposal: suggestion.proposal,
      status: suggestion.status,
      createdAt: suggestion.createdAt,
      text: message.text,
      sentAt: message.sentAt,
      tgUserId: message.tgUserId,
    })
    .from(suggestion)
    .innerJoin(message, eq(message.id, suggestion.messageId))
    .where(
      and(
        eq(suggestion.projectId, projectId),
        eq(suggestion.blocksLaunch, true),
        isNull(suggestion.blockerSolvedAt),
        inArray(suggestion.status, ["pending", "confirmed"]),
      ),
    )
    .orderBy(desc(suggestion.createdAt))
    .limit(limit);
}

export async function lockSuggestionRow(tx: DbExecutor, id: string) {
  const [row] = await tx.select().from(suggestion).where(eq(suggestion.id, id)).for("update");
  return row;
}

export async function solveBlocker(
  tx: DbExecutor,
  id: string,
  by: string,
  at: Date,
): Promise<void> {
  await tx
    .update(suggestion)
    .set({ blockerSolvedAt: at, blockerSolvedBy: by })
    .where(
      and(
        eq(suggestion.id, id),
        eq(suggestion.blocksLaunch, true),
        isNull(suggestion.blockerSolvedAt),
      ),
    );
}
