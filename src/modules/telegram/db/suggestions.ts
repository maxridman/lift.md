import { and, asc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { media, message, paidCall, suggestion, transcript } from "./schema";

/** Data access for telegram.transcript and telegram.suggestion; only the telegram services call it. */
export type TranscriptRow = typeof transcript.$inferSelect;
export type SuggestionRow = typeof suggestion.$inferSelect;

/** The voice or audio file of a report, by its stored file id. */
export async function selectVoiceByFile(tx: DbExecutor, fileId: string) {
  const [row] = await tx
    .select({ mediaId: media.id, messageId: media.messageId, kind: media.kind })
    .from(media)
    .where(and(eq(media.fileId, fileId), inArray(media.kind, ["voice", "audio"])));
  return row ? { ...row, fileId } : undefined;
}

/**
 * Takes the lease to call a paid provider for one item (a media row for
 * speech-to-text, a message for the model): true for the one caller that
 * won it. A lease older than `staleBefore` (a crashed worker) can be taken
 * over.
 */
export async function claimTranscription(
  tx: DbExecutor,
  mediaId: string,
  now: Date,
  staleBefore: Date,
): Promise<boolean> {
  const won = await tx
    .update(media)
    .set({ transcribeClaimedAt: now })
    .where(
      and(
        eq(media.id, mediaId),
        or(isNull(media.transcribeClaimedAt), lt(media.transcribeClaimedAt, staleBefore)),
      ),
    )
    .returning({ id: media.id });
  return won.length > 0;
}

export async function releaseTranscription(tx: DbExecutor, mediaId: string): Promise<void> {
  await tx.update(media).set({ transcribeClaimedAt: null }).where(eq(media.id, mediaId));
}

export async function claimStructuring(
  tx: DbExecutor,
  messageId: string,
  now: Date,
  staleBefore: Date,
): Promise<boolean> {
  const won = await tx
    .update(message)
    .set({ structureClaimedAt: now })
    .where(
      and(
        eq(message.id, messageId),
        isNull(message.structuredAt),
        or(isNull(message.structureClaimedAt), lt(message.structureClaimedAt, staleBefore)),
      ),
    )
    .returning({ id: message.id });
  return won.length > 0;
}

export async function releaseStructuring(tx: DbExecutor, messageId: string): Promise<void> {
  await tx.update(message).set({ structureClaimedAt: null }).where(eq(message.id, messageId));
}

/** Reports with a target that were never sorted, oldest first (the sweep's work). */
export async function selectUnstructured(
  tx: DbExecutor,
  options: { createdBefore: Date; claimStaleBefore: Date; limit: number },
): Promise<string[]> {
  const rows = await tx
    .select({ id: message.id })
    .from(message)
    .where(
      and(
        eq(message.status, "ready"),
        isNull(message.structuredAt),
        lt(message.createdAt, options.createdBefore),
        or(
          isNull(message.structureClaimedAt),
          lt(message.structureClaimedAt, options.claimStaleBefore),
        ),
      ),
    )
    .orderBy(asc(message.createdAt))
    .limit(options.limit);
  return rows.map((r) => r.id);
}

/** A media row with its stored file (the fetch's own trigger for transcription). */
export async function selectStoredVoice(tx: DbExecutor, mediaId: string) {
  const [row] = await tx
    .select({
      mediaId: media.id,
      messageId: media.messageId,
      fileId: media.fileId,
      kind: media.kind,
    })
    .from(media)
    .where(
      and(
        eq(media.id, mediaId),
        eq(media.status, "stored"),
        inArray(media.kind, ["voice", "audio"]),
        sql`${media.fileId} IS NOT NULL`,
      ),
    );
  return row;
}

export async function selectTranscript(
  tx: DbExecutor,
  messageId: string,
): Promise<TranscriptRow | undefined> {
  const [row] = await tx.select().from(transcript).where(eq(transcript.messageId, messageId));
  return row;
}

/** One transcript per message; false when one exists already. */
export async function insertTranscript(
  tx: DbExecutor,
  row: typeof transcript.$inferInsert,
): Promise<boolean> {
  const inserted = await tx
    .insert(transcript)
    .values(row)
    .onConflictDoNothing()
    .returning({ id: transcript.messageId });
  return inserted.length > 0;
}

export async function lockMessage(tx: DbExecutor, id: string) {
  const [row] = await tx.select().from(message).where(eq(message.id, id)).for("update");
  return row;
}

export async function markStructured(tx: DbExecutor, id: string, at: Date): Promise<void> {
  await tx.update(message).set({ structuredAt: at }).where(eq(message.id, id));
}

export async function insertSuggestions(
  tx: DbExecutor,
  rows: (typeof suggestion.$inferInsert)[],
): Promise<void> {
  if (rows.length > 0) await tx.insert(suggestion).values(rows);
}

export async function selectSuggestionsOfMessage(
  tx: DbExecutor,
  messageId: string,
): Promise<SuggestionRow[]> {
  return tx
    .select()
    .from(suggestion)
    .where(eq(suggestion.messageId, messageId))
    .orderBy(suggestion.origin, suggestion.position);
}

/**
 * Spends one paid call of `kind` for a sender on `day`, and one of the day's
 * total (`tg_user_id` 0): true if both were under their limits. Run it in a
 * transaction: a refused total must roll back the sender's count.
 */
export async function spendPaidCall(
  tx: DbExecutor,
  call: { tgUserId: number; day: string; kind: "stt" | "llm" },
  limits: { sender: number; everyone: number },
): Promise<boolean> {
  for (const [tgUserId, limit] of [
    [call.tgUserId, limits.sender],
    [0, limits.everyone],
  ] as const) {
    const rows = await tx
      .insert(paidCall)
      .values({ tgUserId, day: call.day, kind: call.kind, calls: 1 })
      .onConflictDoUpdate({
        target: [paidCall.tgUserId, paidCall.day, paidCall.kind],
        set: { calls: sql`${paidCall.calls} + 1` },
        setWhere: sql`${paidCall.calls} < ${limit}`,
      })
      .returning({ calls: paidCall.calls });
    if (rows.length === 0) return false;
  }
  return true;
}

/** Whether a later message of this burst has words (text, caption, or a voice note). */
export async function burstHasWords(tx: DbExecutor, rootId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: message.id })
    .from(message)
    .where(
      and(
        eq(message.burstRootId, rootId),
        // An address typed to answer "which lift?" says nothing about the photos (ADR-087).
        or(
          and(eq(message.answersQuestion, false), sql`length(trim(${message.text})) > 0`),
          inArray(message.kind, ["voice", "audio"]),
        ),
      ),
    )
    .limit(1);
  return row !== undefined;
}

/**
 * Whether another pending suggestion of the same visit or burst would put
 * the photos into the lift's history (a visit, note or photo): then a part
 * confirmed first leaves the photos for it (CRM revision 1, remark 7).
 */
export async function hasPendingHistorySibling(
  db: DbExecutor,
  input: { suggestionId: string; visitId: string | null; rootId: string },
): Promise<boolean> {
  const group = input.visitId
    ? eq(message.visitId, input.visitId)
    : or(eq(message.id, input.rootId), eq(message.burstRootId, input.rootId));
  const rows = await db
    .select({ id: suggestion.id })
    .from(suggestion)
    .innerJoin(message, eq(message.id, suggestion.messageId))
    .where(
      and(
        group,
        eq(suggestion.status, "pending"),
        inArray(suggestion.kind, ["visit", "other", "media"]),
        sql`${suggestion.id} <> ${input.suggestionId}`,
      ),
    )
    .limit(1);
  return rows.length > 0;
}
