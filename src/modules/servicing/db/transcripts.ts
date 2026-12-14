import { and, count, eq, gte, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { fileTranscript, serviceLogEntry, serviceLogFile } from "./schema";

/** Data access for visit voice notes as text. Services authorize first. */

/** The live log entry a servicing file is attached to, with its author. */
export async function selectEntryOfFile(db: DbExecutor, fileId: string) {
  const [row] = await db
    .select({
      entryId: serviceLogFile.entryId,
      authorId: serviceLogEntry.authorId,
      source: serviceLogEntry.source,
    })
    .from(serviceLogFile)
    .innerJoin(serviceLogEntry, eq(serviceLogEntry.id, serviceLogFile.entryId))
    .where(and(eq(serviceLogFile.fileId, fileId), isNull(serviceLogEntry.deletedAt)));
  return row ?? null;
}

/** The files of a log entry, in order. */
export async function selectEntryFileIds(db: DbExecutor, entryId: string): Promise<string[]> {
  const rows = await db
    .select({ fileId: serviceLogFile.fileId })
    .from(serviceLogFile)
    .where(eq(serviceLogFile.entryId, entryId))
    .orderBy(serviceLogFile.position);
  return rows.map((r) => r.fileId);
}

export async function isTranscribed(db: DbExecutor, fileId: string): Promise<boolean> {
  const [row] = await db
    .select({ fileId: fileTranscript.fileId })
    .from(fileTranscript)
    .where(and(eq(fileTranscript.fileId, fileId), isNotNull(fileTranscript.transcribedAt)));
  return row !== undefined;
}

/**
 * Takes the lease on one file's speech-to-text call: true when this worker
 * may call the provider (no row yet, or an unfinished one whose lease is
 * older than `staleBefore`).
 */
export async function claimFileTranscript(
  db: DbExecutor,
  input: { fileId: string; entryId: string; at: Date; staleBefore: Date },
): Promise<boolean> {
  const rows = await db
    .insert(fileTranscript)
    .values({ fileId: input.fileId, entryId: input.entryId, claimedAt: input.at })
    .onConflictDoUpdate({
      target: fileTranscript.fileId,
      set: { claimedAt: input.at },
      setWhere: and(
        isNull(fileTranscript.transcribedAt),
        lt(fileTranscript.claimedAt, input.staleBefore),
      ),
    })
    .returning({ fileId: fileTranscript.fileId });
  return rows.length > 0;
}

/**
 * Gives this worker's lease back after a provider error, so the retry may
 * claim it at once; `claimedAt` is the lease's own stamp, so a lease another
 * worker took over meanwhile is left alone.
 */
export async function releaseFileTranscript(
  db: DbExecutor,
  fileId: string,
  claimedAt: Date,
): Promise<void> {
  await db
    .update(fileTranscript)
    .set({ claimedAt: sql`'epoch'::timestamptz` })
    .where(
      and(
        eq(fileTranscript.fileId, fileId),
        eq(fileTranscript.claimedAt, claimedAt),
        isNull(fileTranscript.transcribedAt),
      ),
    );
}

/** Stores the text once; false when another worker already did. */
export async function storeFileTranscript(
  db: DbExecutor,
  input: {
    fileId: string;
    /** The lease's stamp: only the worker holding it stores. */
    claimedAt: Date;
    at: Date;
    provider: string;
    model: string;
    language: string | null;
    confidence: number | null;
    text: string;
  },
): Promise<boolean> {
  const rows = await db
    .update(fileTranscript)
    .set({
      transcribedAt: input.at,
      provider: input.provider,
      model: input.model,
      language: input.language,
      confidence: input.confidence === null ? null : input.confidence.toFixed(3),
      text: input.text,
    })
    .where(
      and(
        eq(fileTranscript.fileId, input.fileId),
        eq(fileTranscript.claimedAt, input.claimedAt),
        isNull(fileTranscript.transcribedAt),
      ),
    )
    .returning({ fileId: fileTranscript.fileId });
  return rows.length > 0;
}

/**
 * Speech-to-text calls claimed for one author's visits since `since` (the
 * daily limit), finished or still running; a released lease does not count.
 */
export async function countAuthorTranscripts(
  db: DbExecutor,
  authorId: string,
  since: Date,
): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(fileTranscript)
    .innerJoin(serviceLogEntry, eq(serviceLogEntry.id, fileTranscript.entryId))
    .where(and(eq(serviceLogEntry.authorId, authorId), gte(fileTranscript.claimedAt, since)));
  return row?.n ?? 0;
}

/** Finished transcripts of these files, for the history. */
export async function selectTranscripts(db: DbExecutor, fileIds: readonly string[]) {
  if (fileIds.length === 0) return [];
  return db
    .select({ fileId: fileTranscript.fileId, text: fileTranscript.text })
    .from(fileTranscript)
    .where(
      and(inArray(fileTranscript.fileId, [...fileIds]), isNotNull(fileTranscript.transcribedAt)),
    );
}
