import { recordAudit } from "@/modules/audit";
import { type ObjectStorage, readStoredFile } from "@/modules/documents";
import type { Db } from "@/platform/db/transaction";
import { emit, markProcessed } from "@/platform/outbox";

import { insertTranscript, selectTranscript, selectVoiceByFile } from "../db/suggestions";
import type { Transcriber } from "../ports";
import { botActor } from "./outbound";

/**
 * Voice notes to text (M5 phase 6, ADR-063). Runs on documents'
 * `documents.file.scanned.v1`, so a voice file reaches the speech-to-text
 * provider only once it is servable (scanned clean, or no scanner). The
 * transcript is personal data: it is stored for reviewers and never logged
 * or audited as text.
 */
export const TRANSCRIBE_SUBSCRIBER = "telegram.transcribe";
export const TRANSCRIPT_READY = "telegram.transcript.ready.v1";

/** Voice notes are at most 20 MB (ADR-018), audio files 50 MB. */
const MAX_AUDIO_BYTES = 50 * 1024 * 1024;

export interface TranscribeDeps {
  storage: ObjectStorage;
  /** Unset (no ELEVENLABS_API_KEY): voice notes stay for the office to listen to. */
  transcriber?: Transcriber;
}

export type TranscribeOutcome = "transcribed" | "failed" | "skipped" | "done" | "duplicate";

/** Worker handler; network errors and 429/5xx are thrown for a retry. */
export async function transcribeVoice(
  db: Db,
  deps: TranscribeDeps,
  job: { fileId: string; ownerModule: string; eventId: string },
): Promise<{ outcome: TranscribeOutcome }> {
  if (job.ownerModule !== "telegram" || !deps.transcriber) return { outcome: "skipped" };
  const voice = await selectVoiceByFile(db, job.fileId);
  if (!voice) return { outcome: "skipped" };
  if (await selectTranscript(db, voice.messageId)) return { outcome: "done" };

  const actor = botActor(job.eventId);
  const file = await readStoredFile(db, actor, deps.storage, {
    fileId: job.fileId,
    ownerModule: "telegram",
    permission: "telegram.chats.manage",
    maxBytes: MAX_AUDIO_BYTES,
    servable: true,
  });
  const transcriber = deps.transcriber;
  let heard: { text: string; language: string | null; confidence: number | null };
  let failed = false;
  try {
    heard = await transcriber.transcribe({
      bytes: file.bytes,
      name: file.originalName,
      mimeType: file.mimeType,
    });
  } catch (error) {
    // A refused file (format, length) won't get better: the office listens to it instead.
    if (!(error instanceof Error && "permanent" in error && error.permanent === true)) throw error;
    heard = { text: "", language: null, confidence: null };
    failed = true;
  }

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
      text: heard.text.slice(0, 20_000),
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
        chars: heard.text.length,
        ...(failed ? { failed: true } : {}),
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
