import { recordAudit } from "@/modules/audit";
import { type AllowedType, type ObjectStorage, storeFile } from "@/modules/documents";
import type { Db } from "@/platform/db/transaction";
import { emit } from "@/platform/outbox";
import { DomainError } from "@/platform/problem";

import { selectChatById } from "../db/chats";
import { selectLiveLinkByUser } from "../db/links";
import { lockMedia, selectMediaForFetch, setMediaStatus } from "../db/messages";
import { botLocale, botText } from "../engine/texts";
import type { TelegramGateway } from "../ports";
import { botActor, queueMessage } from "./outbound";
import { VOICE_STORED } from "./voice";

/**
 * Downloads a report's file from Telegram into storage (M5 phase 5,
 * ADR-063). Only linked senders' files in kept messages get a media row, so
 * nothing from strangers is ever fetched. The stored file is scanned by
 * documents before anyone can open it. The cloud Bot API serves files up to
 * 20 MB; our own bot-api server (TELEGRAM_API_ROOT) up to the ADR-018 limits.
 */
export const MEDIA_RECEIVED = "telegram.media.received.v1";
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
  return finish(db, job, "stored", fileId, null, media.kind);
}

async function finish(
  db: Db,
  job: { mediaId: string; eventId: string },
  status: "stored" | "too_large" | "failed",
  fileId: string | null,
  reason: string | null,
  kind?: string,
): Promise<{ outcome: FetchOutcome }> {
  return db.transaction(async (tx) => {
    const locked = await lockMedia(tx, job.mediaId);
    if (!locked || locked.status !== "pending") return { outcome: "done" as const };
    await setMediaStatus(tx, job.mediaId, status, fileId);
    if (status === "stored" && (kind === "voice" || kind === "audio")) {
      // The scan may have finished before this commit; this event covers that order.
      await emit(tx, botActor(job.eventId), {
        type: VOICE_STORED,
        aggregateType: "telegram_media",
        aggregateId: job.mediaId,
        payload: { mediaId: job.mediaId },
      });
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
      text: botText(botLocale(null, link?.languageCode))("tooLarge", {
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
