import { recordAudit } from "@/modules/audit";
import { describeFiles, type ObjectStorage, readStoredFile } from "@/modules/documents";
import { systemActor } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { NotFound } from "@/platform/problem";

import {
  claimFileTranscript,
  countAuthorTranscripts,
  isTranscribed,
  releaseFileTranscript,
  selectEntryFileIds,
  selectEntryOfFile,
  storeFileTranscript,
} from "../db/transcripts";
import type { Transcriber } from "../ports";

/**
 * A visit's voice notes as text (Max, 2026-12-14: "transcribed like the
 * bot's"; ADR-063's speech-to-text, ElevenLabs Scribe). Two events can start
 * it, and whichever comes second does the work: documents'
 * `documents.file.scanned.v1` (the file became servable) and our own
 * `servicing.log_files.attached.v1` (the visit was saved with it). A file
 * reaches the provider only once it is servable and attached to a live
 * entry, only audio, at most once (a lease), and within the author's daily
 * limit. The text is personal data: shown in the lift's history, never
 * logged or audited as text.
 */
export const TRANSCRIBE_VISIT_SUBSCRIBER = "servicing.transcribe";
export const LOG_FILES_ATTACHED = "servicing.log_files.attached.v1";

const MB = 1024 * 1024;
/** Matches the voice note upload limit (m4a and webm, 20 MB). */
const MAX_BYTES = 20 * MB;
/** A worker that crashed mid-call loses its lease after this long. */
const LEASE_MS = 15 * 60_000;
/** Speech-to-text calls per visit author in 24 hours (about 5 hours of notes at 5 minutes each). */
export const VISIT_TRANSCRIPTS_PER_DAY = 60;
const DAY_MS = 24 * 60 * 60_000;
const MAX_TEXT = 20_000;

export interface TranscribeVisitDeps {
  storage: ObjectStorage;
  /** Unset (no ELEVENLABS_API_KEY): voice notes stay audio only. */
  transcriber?: Transcriber;
  now?: () => Date;
}

export type TranscribeVisitJob = { eventId: string } & (
  { fileId: string; ownerModule: string } | { entryId: string; fileIds: readonly string[] }
);

export type VisitTranscribeOutcome =
  "transcribed" | "failed" | "over_limit" | "skipped" | "waiting" | "busy" | "done";

function isPermanent(error: unknown): boolean {
  return error instanceof Error && "permanent" in error && error.permanent === true;
}

/** Worker handler; network, auth, quota and 5xx errors are thrown for a retry. */
export async function transcribeVisitVoice(
  db: Db,
  deps: TranscribeVisitDeps,
  job: TranscribeVisitJob,
): Promise<{ outcomes: VisitTranscribeOutcome[] }> {
  if ("ownerModule" in job) {
    if (job.ownerModule !== "servicing") return { outcomes: ["skipped"] };
    return { outcomes: [await transcribeOne(db, deps, job.eventId, job.fileId)] };
  }
  // Only files the event names that are still on that entry.
  const onEntry = new Set(await selectEntryFileIds(db, job.entryId));
  const outcomes: VisitTranscribeOutcome[] = [];
  for (const fileId of job.fileIds) {
    outcomes.push(
      onEntry.has(fileId) ? await transcribeOne(db, deps, job.eventId, fileId) : "skipped",
    );
  }
  return { outcomes };
}

async function transcribeOne(
  db: Db,
  deps: TranscribeVisitDeps,
  eventId: string,
  fileId: string,
): Promise<VisitTranscribeOutcome> {
  const now = deps.now ?? (() => new Date());
  const transcriber = deps.transcriber;
  if (!transcriber) return "skipped";
  // Uploaded but the visit isn't saved yet: the visit's own event comes next.
  const entry = await selectEntryOfFile(db, fileId);
  if (!entry) return "skipped";
  // A visit filed from a Telegram report: its voice notes were transcribed there.
  if (entry.source === "telegram") return "skipped";
  if (await isTranscribed(db, fileId)) return "done";

  const actor = systemActor("worker:servicing", ["servicing.read"], { requestId: eventId });
  const [described] = await describeFiles(
    db,
    actor,
    { fileIds: [fileId] },
    { ownerModule: "servicing", permission: "servicing.read" },
  );
  // Still being checked (its scan event comes next), or not a voice note.
  if (!described) return "waiting";
  if (!described.mimeType.startsWith("audio/")) return "skipped";

  let file;
  try {
    file = await readStoredFile(db, actor, deps.storage, {
      fileId,
      ownerModule: "servicing",
      permission: "servicing.read",
      maxBytes: MAX_BYTES,
      servable: true,
    });
  } catch (error) {
    // Not scanned yet (the scan's event comes next) or infected (never sent anywhere).
    if (error instanceof NotFound) return "waiting";
    throw error;
  }

  const at = now();
  const spent = await countAuthorTranscripts(db, entry.authorId, new Date(at.getTime() - DAY_MS));
  if (spent >= VISIT_TRANSCRIPTS_PER_DAY) return "over_limit";
  const won = await db.transaction((tx) =>
    claimFileTranscript(tx, {
      fileId,
      entryId: entry.entryId,
      at,
      staleBefore: new Date(at.getTime() - LEASE_MS),
    }),
  );
  if (!won) return "busy";

  let heard: { text: string; language: string | null; confidence: number | null };
  let failed = false;
  try {
    heard = await transcriber.transcribe({
      bytes: file.bytes,
      name: file.originalName,
      mimeType: file.mimeType,
    });
  } catch (error) {
    if (!isPermanent(error)) {
      await db.transaction((tx) => releaseFileTranscript(tx, fileId, at));
      throw error;
    }
    // The provider refused this file for good: it stays a voice note without text.
    heard = { text: "", language: null, confidence: null };
    failed = true;
  }

  const text = heard.text.trim().slice(0, MAX_TEXT);
  const language = heard.language ? heard.language.slice(0, 8) : null;
  const confidence =
    heard.confidence !== null && heard.confidence >= 0 && heard.confidence <= 1
      ? heard.confidence
      : null;
  return db.transaction(async (tx) => {
    const stored = await storeFileTranscript(tx, {
      fileId,
      claimedAt: at,
      at: now(),
      provider: transcriber.provider,
      model: transcriber.model,
      language,
      confidence,
      text,
    });
    if (!stored) return "done" as const;
    await recordAudit(tx, actor, {
      action: "servicing.transcript.create",
      entityType: "service_log_entry",
      entityId: entry.entryId,
      after: {
        fileId,
        provider: transcriber.provider,
        model: transcriber.model,
        language,
        chars: text.length,
        ...(failed ? { failed: true } : {}),
      },
    });
    return failed ? ("failed" as const) : ("transcribed" as const);
  });
}
