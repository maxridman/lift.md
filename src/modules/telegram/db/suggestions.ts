import { and, asc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { media, message, suggestion, transcript } from "./schema";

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
