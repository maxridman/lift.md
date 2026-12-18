import { recordAudit } from "@/modules/audit";
import { type AllowedType, type ObjectStorage, storeFile } from "@/modules/documents";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { DomainError } from "@/platform/problem";

import { selectChatById } from "../db/chats";
import { selectLiveLinkByUser } from "../db/links";
import {
  lockMedia,
  selectMediaForFetch,
  selectUnheardVoices,
  setMediaStatus,
} from "../db/messages";
import { linkLocale, botText } from "../engine/texts";
import { qrTokenIn } from "../engine/target";
import type { QrReader, TelegramGateway } from "../ports";
import { targetFromSticker } from "./intake";
import { botActor, queueMessage } from "./outbound";
import { insertTranscript } from "../db/suggestions";
import { TRANSCRIPT_READY, VOICE_STORED } from "./voice";

/**
 * Downloads a report's file from Telegram into storage (M5 phase 5,
 * ADR-063). Only linked senders' files in kept messages get a media row, so
 * nothing from strangers is ever fetched. The stored file is scanned by
 * documents before anyone can open it. The cloud Bot API serves files up to
 * 20 MB; our own bot-api server (TELEGRAM_API_ROOT) up to the ADR-018 limits.
 */
export { MEDIA_RECEIVED } from "./media-events";
export const FETCH_SUBSCRIBER = "telegram.fetch-media";

const MB = 1024 * 1024;
/** Telegram's own limit for bots on the cloud API. */
export const CLOUD_FILE_LIMIT = 20 * MB;

/** Types and size limits per kind of Telegram file (ADR-018: photos 20 MB, video 200 MB). */
const KINDS: Record<string, { types: readonly AllowedType[]; maxBytes: number }> = {
  photo: { types: ["jpg", "png", "webp", "heic"], maxBytes: 20 * MB },
  video: { types: ["mp4", "mov"], maxBytes: 200 * MB },
  voice: { types: ["ogg", "mp3", "m4a"], maxBytes: 20 * MB },
  audio: { types: ["mp3", "m4a", "ogg"], maxBytes: 50 * MB },
  document: {
    types: ["pdf", "jpg", "png", "webp", "heic", "mp4", "mov"],
    maxBytes: 200 * MB,
  },
};

export interface FetchDeps {
  gateway: TelegramGateway;
  storage: ObjectStorage;
  /** What the gateway can serve: CLOUD_FILE_LIMIT, or more through the local server. */
  maxDownloadBytes: number;
  /** Reads a photographed QR sticker (bot v2); unset, photos never name a lift. */
  qrReader?: QrReader;
  now?: () => Date;
}

export type FetchOutcome = "stored" | "too_large" | "failed" | "done";

/** Worker handler for `telegram.media.received.v1`; network errors are thrown for a retry. */
export async function fetchMedia(
  db: Db,
  deps: FetchDeps,
  job: { mediaId: string; eventId: string },
): Promise<{ outcome: FetchOutcome }> {
  const now = deps.now ?? (() => new Date());
  const found = await selectMediaForFetch(db, job.mediaId);
  if (!found || found.media.status !== "pending") return { outcome: "done" };
  const { media, message } = found;
  const spec = KINDS[media.kind];
  if (!spec) return finish(db, job, "failed", null, "kind");
  const limit = Math.min(spec.maxBytes, deps.maxDownloadBytes);
  if (media.sizeBytes !== null && media.sizeBytes > limit) {
    return tooLarge(db, job, message, limit);
  }
  const located = await deps.gateway.getFile(media.tgFileId);
  if (located.sizeBytes !== null && located.sizeBytes > limit) {
    return tooLarge(db, job, message, limit);
  }
  const bytes = await readCapped(await deps.gateway.downloadFile(located.path), limit);
  if (!bytes) return tooLarge(db, job, message, limit);

  const actor = botActor(job.eventId, message.userId);
  let fileId: string;
  try {
    ({ fileId } = await storeFile(
      db,
      actor,
      deps.storage,
      {
        ownerModule: "telegram",
        permission: "telegram.chats.manage",
        originalName: `${media.kind}-${media.tgFileUniqueId}`,
        bytes,
        allowedTypes: spec.types,
        maxBytes: limit,
      },
      { now },
    ));
  } catch (error) {
    // A refused type or an empty file won't get better on a retry.
    if (error instanceof DomainError) return finish(db, job, "failed", null, error.code);
    throw error;
  }
  // Read before the transaction (CPU work); applied in it, so a retry redoes both.
  const sticker =
    media.kind === "photo" && message.status === "awaiting_target"
      ? await stickerIn(deps.qrReader, bytes)
      : null;
  return finish(
    db,
    job,
    "stored",
    fileId,
    null,
    media.kind,
    sticker ? { token: sticker, messageId: message.id, now: now() } : undefined,
  );
}

/**
 * The first lift sticker's token among a photo's QR codes. The photo is not
 * yet scanned: zxing reads it inside WebAssembly, and a photo it can't read
 * just names no lift.
 */
async function stickerIn(reader: QrReader | undefined, bytes: Uint8Array): Promise<string | null> {
  if (!reader) return null;
  let codes: string[];
  try {
    codes = await reader.read(bytes);
  } catch {
    // An unreadable photo names no lift; the question stays for the sender.
    return null;
  }
  for (const code of codes) {
    const token = qrTokenIn(code.slice(0, 500));
    if (token) return token;
  }
  return null;
}

async function finish(
  db: Db,
  job: { mediaId: string; eventId: string },
  status: "stored" | "too_large" | "failed",
  fileId: string | null,
  reason: string | null,
  kind?: string,
  sticker?: { token: string; messageId: string; now: Date },
): Promise<{ outcome: FetchOutcome }> {
  return db.transaction(async (tx) => {
    const locked = await lockMedia(tx, job.mediaId);
    if (!locked || locked.status !== "pending") return { outcome: "done" as const };
    await setMediaStatus(tx, job.mediaId, status, fileId);
    if (sticker) {
      await targetFromSticker(
        { tx, now: sticker.now, requestId: job.eventId },
        sticker.messageId,
        sticker.token,
      );
    }
    if (status === "stored" && (kind === "voice" || kind === "audio")) {
      // The scan may have finished before this commit; this event covers that order.
      await emit(tx, botActor(job.eventId), {
        type: VOICE_STORED,
        aggregateType: "telegram_media",
        aggregateId: job.mediaId,
        payload: { mediaId: job.mediaId },
      });
    }
    if (status !== "stored" && (locked.kind === "voice" || locked.kind === "audio")) {
      await unheard(tx, botActor(job.eventId), locked.messageId, status);
    }
    await recordAudit(tx, botActor(job.eventId), {
      action: "telegram.media.fetch",
      entityType: "telegram_media",
      entityId: job.mediaId,
      after: { status, fileId, ...(reason ? { reason } : {}) },
    });
    return { outcome: status };
  });
}

/**
 * A voice note the bot can't fetch is never heard: an empty transcript lets
 * the bot still ask which lift it is about (a voice report's question waits
 * for its transcript; Max 2026-12-14), and the office listens to it instead.
 */
async function unheard(
  tx: DbExecutor,
  actor: ReturnType<typeof botActor>,
  messageId: string,
  reason: string,
): Promise<void> {
  const stored = await insertTranscript(tx, {
    messageId,
    provider: "none",
    model: "none",
    language: null,
    confidence: null,
    text: "",
  });
  if (!stored) return;
  await recordAudit(tx, actor, {
    action: "telegram.transcript.create",
    entityType: "telegram_message",
    entityId: messageId,
    after: { provider: "none", chars: 0, failed: true, reason },
  });
  await emit(tx, actor, {
    type: TRANSCRIPT_READY,
    aggregateType: "telegram_message",
    aggregateId: messageId,
    payload: { messageId },
  });
}

/** How long a voice report may wait to be heard before the bot asks about it anyway. */
export const UNHEARD_AFTER_MS = 3 * 60_000;
const UNHEARD_WINDOW_MS = 2 * 60 * 60_000;

/**
 * The worker's sweep: a voice report never heard within three minutes (the
 * file never arrived, the scan or the speech-to-text provider kept failing,
 * or no transcriber is set) gets an empty transcript, so the bot still asks
 * which lift it is about. A transcript that comes later is not stored; the
 * office listens to the note. Answers how many were let through.
 */
export async function sweepUnheardVoices(db: Db, deps: { now?: () => Date } = {}): Promise<number> {
  const at = (deps.now ?? (() => new Date()))();
  const rows = await selectUnheardVoices(db, {
    before: new Date(at.getTime() - UNHEARD_AFTER_MS),
    after: new Date(at.getTime() - UNHEARD_WINDOW_MS),
    limit: 50,
  });
  for (const row of rows) {
    await db.transaction((tx) => unheard(tx, botActor(newId(at)), row.id, "timeout"));
  }
  return rows.length;
}

/** Too big for the bot: the sender is told to upload it from the lift's page instead. */
async function tooLarge(
  db: Db,
  job: { mediaId: string; eventId: string },
  message: { chatId: string; tgMessageId: number; userId: string },
  limit: number,
): Promise<{ outcome: FetchOutcome }> {
  const result = await finish(db, job, "too_large", null, null);
  if (result.outcome !== "too_large") return result;
  await db.transaction(async (tx) => {
    const chat = await selectChatById(tx, message.chatId);
    const link = await selectLiveLinkByUser(tx, message.userId);
    if (!chat) return;
    await queueMessage(tx, {
      cause: ["too-large", job.mediaId],
      tgChatId: chat.tgChatId,
      replyTo: message.tgMessageId,
      text: botText(linkLocale(link))("tooLarge", {
        mb: Math.floor(limit / MB),
      }),
    });
  });
  return result;
}

/** Reads a download into memory, or null once it passes the limit. */
async function readCapped(
  stream: AsyncIterable<Uint8Array>,
  limit: number,
): Promise<Uint8Array | null> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.byteLength;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}
