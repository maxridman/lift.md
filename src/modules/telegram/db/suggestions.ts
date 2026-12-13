import { and, eq, inArray } from "drizzle-orm";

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
