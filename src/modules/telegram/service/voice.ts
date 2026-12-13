import { recordAudit } from "@/modules/audit";
import { type ObjectStorage, readStoredFile } from "@/modules/documents";
import type { Db } from "@/platform/db/transaction";
import { emit, markProcessed } from "@/platform/outbox";
import { NotFound } from "@/platform/problem";

import {
  claimTranscription,
  insertTranscript,
  releaseTranscription,
  selectStoredVoice,
  selectTranscript,
  selectVoiceByFile,
} from "../db/suggestions";
import { cleanText } from "../engine/structure";
import { isPermanentError, type Transcriber } from "../ports";
import { selectMessage } from "../db/messages";
import { botActor } from "./outbound";
import { spendPaid } from "./structure";

/**
 * Voice notes to text (M5 phase 6, ADR-063). Two events can start it, and
 * whichever comes second does the work: documents' `documents.file.scanned.v1`
 * (the file became servable: scanned clean, or no scanner configured) and
 * our own `telegram.voice.stored.v1` (the fetch linked the file to its
 * report). A voice file reaches the provider only once it is servable, and
 * only one worker at a time calls the paid provider for it (a lease). The
 * transcript is personal data: stored for reviewers, never logged or audited
 * as text.
 */
export const TRANSCRIBE_SUBSCRIBER = "telegram.transcribe";
export const TRANSCRIPT_READY = "telegram.transcript.ready.v1";
export const VOICE_STORED = "telegram.voice.stored.v1";

const MB = 1024 * 1024;
/** ADR-018: voice notes at most 20 MB, audio files 50 MB (as fetched). */
const MAX_BYTES: Record<string, number> = { voice: 20 * MB, audio: 50 * MB };
/** A worker that crashed mid-call loses its lease after this long. */
const LEASE_MS = 15 * 60_000;

export interface TranscribeDeps {
  storage: ObjectStorage;
  /** Unset (no ELEVENLABS_API_KEY): voice notes go to the office untranscribed (the sweep). */
  transcriber?: Transcriber;
  now?: () => Date;
}

export type TranscribeOutcome =
  "transcribed" | "failed" | "skipped" | "waiting" | "busy" | "done" | "duplicate";

export type TranscribeJob = { eventId: string } & (
  { fileId: string; ownerModule: string } | { mediaId: string }
);

/** Worker handler; network, auth, quota and 5xx errors are thrown for a retry. */
export async function transcribeVoice(
  db: Db,
  deps: TranscribeDeps,
  job: TranscribeJob,
): Promise<{ outcome: TranscribeOutcome }> {
  const now = deps.now ?? (() => new Date());
  if ("ownerModule" in job && job.ownerModule !== "telegram") return { outcome: "skipped" };
  const voice =
    "mediaId" in job
      ? await voiceOfMedia(db, job.mediaId)
      : await selectVoiceByFile(db, job.fileId);
  // Scanned before the fetch linked it: the fetch's own event comes next.
  if (!voice) return { outcome: "skipped" };
  if (await selectTranscript(db, voice.messageId)) return { outcome: "done" };
  const transcriber = deps.transcriber;
  if (!transcriber) return { outcome: "skipped" };

  const actor = botActor(job.eventId);
  let file;
  try {
    file = await readStoredFile(db, actor, deps.storage, {
      fileId: voice.fileId,
      ownerModule: "telegram",
      permission: "telegram.chats.manage",
      maxBytes: MAX_BYTES[voice.kind] ?? 20 * MB,
      servable: true,
    });
  } catch (error) {
    // Not scanned yet (the scan's event comes next) or infected (never sent anywhere).
    if (error instanceof NotFound) return { outcome: "waiting" };
    throw error;
  }
  const at = now();
  const won = await db.transaction((tx) =>
    claimTranscription(tx, voice.mediaId, at, new Date(at.getTime() - LEASE_MS)),
  );
  if (!won) return { outcome: "busy" };

  let heard: { text: string; language: string | null; confidence: number | null };
  let failed = false;
  let overLimit = false;
  const sender = await selectMessage(db, voice.messageId);
  if (!sender || !(await spendPaid(db, sender.tgUserId, "stt", now()))) {
    // Past today's limit: the office listens to it instead (an empty transcript).
    heard = { text: "", language: null, confidence: null };
    overLimit = true;
  } else {
    try {
      heard = await transcriber.transcribe({
        bytes: file.bytes,
        name: file.originalName,
        mimeType: file.mimeType,
      });
    } catch (error) {
      if (!isPermanentError(error)) {
        await db.transaction((tx) => releaseTranscription(tx, voice.mediaId));
        throw error;
      }
      // The provider refused this file for good: the office listens to it instead.
      heard = { text: "", language: null, confidence: null };
      failed = true;
    }
  }

  const text = cleanText(heard.text, 20_000);
  return db.transaction(async (tx) => {
    if (!(await markProcessed(tx, TRANSCRIBE_SUBSCRIBER, job.eventId))) {
      return { outcome: "duplicate" as const };
    }
    const stored = await insertTranscript(tx, {
      messageId: voice.messageId,
      provider: transcriber.provider,
      model: transcriber.model,
      language: heard.language,
      confidence: heard.confidence,
      text,
    });
    if (!stored) return { outcome: "done" as const };
    await recordAudit(tx, actor, {
      action: "telegram.transcript.create",
      entityType: "telegram_message",
      entityId: voice.messageId,
      after: {
        provider: transcriber.provider,
        model: transcriber.model,
        language: heard.language,
        chars: text.length,
        ...(failed ? { failed: true } : {}),
        ...(overLimit ? { overLimit: true } : {}),
      },
    });
    await emit(tx, actor, {
      type: TRANSCRIPT_READY,
      aggregateType: "telegram_message",
      aggregateId: voice.messageId,
      payload: { messageId: voice.messageId },
    });
    return { outcome: failed ? ("failed" as const) : ("transcribed" as const) };
  });
}

async function voiceOfMedia(db: Db, mediaId: string) {
  const row = await selectStoredVoice(db, mediaId);
  return row?.fileId ? { ...row, fileId: row.fileId } : undefined;
}
