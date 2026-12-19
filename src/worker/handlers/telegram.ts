import type { ServicingDeps } from "@/modules/servicing";
import type { Job } from "pg-boss";
import { z } from "zod";

import type { ObjectStorage } from "@/modules/documents";
import {
  type FieldReportStructurer,
  fetchMedia,
  processUpdate,
  sendOutbound,
  sendBellNotice,
  sendTaskNotice,
  structureMessage,
  classifyVisit,
  type TelegramGateway,
  type QrReader,
  type Transcriber,
  transcribeVoice,
  understandMessage,
} from "@/modules/telegram";
import type { Db } from "@/platform/db/transaction";

const updateMessage = z.object({
  eventId: z.uuid(),
  payload: z.object({ updateId: z.number().int().nonnegative() }),
});
const sendMessage = z.object({ payload: z.object({ outboundId: z.uuid() }) });

/** `telegram.process-update` (ADR-063): one stored webhook update. */
export function processUpdateHandler(
  db: Db,
  deps: { understands?: boolean; hears?: boolean; servicing?: ServicingDeps } = {},
) {
  return async (job: Pick<Job<unknown>, "data">) => {
    const { eventId, payload } = updateMessage.parse(job.data);
    return processUpdate(db, deps, { updateId: payload.updateId, eventId });
  };
}

const taskNoticeMessage = z.object({ eventId: z.uuid(), payload: z.unknown() });

/** `telegram.task-notice` (ADR-089): a task or its reminder into the person's private chat. */
export function taskNoticeHandler(db: Db) {
  return async (job: Pick<Job<unknown>, "data">) => {
    const parsed = taskNoticeMessage.safeParse(job.data);
    if (!parsed.success) return "invalid_job" as const;
    return sendTaskNotice(db, parsed.data);
  };
}

/** `telegram.bell-notice` (ADR-097): a CRM bell notice into the person's private chat. */
export function bellNoticeHandler(db: Db, deps: { appUrl?: string }) {
  return async (job: Pick<Job<unknown>, "data">) => sendBellNotice(db, deps, job.data);
}

/** `telegram.send`: one queued bot message. */
export function sendHandler(db: Db, gateway: TelegramGateway) {
  return async (job: Pick<Job<unknown>, "data">) => {
    const { payload } = sendMessage.parse(job.data);
    return sendOutbound(db, { gateway }, { outboundId: payload.outboundId });
  };
}

const mediaMessage = z.object({ eventId: z.uuid(), payload: z.object({ mediaId: z.uuid() }) });

/** `telegram.fetch-media`: one report file from Telegram into storage (then scanned). */
export function fetchMediaHandler(
  db: Db,
  deps: {
    gateway: TelegramGateway;
    storage: ObjectStorage;
    maxDownloadBytes: number;
    qrReader?: QrReader;
  },
) {
  return async (job: Pick<Job<unknown>, "data">) => {
    const { eventId, payload } = mediaMessage.parse(job.data);
    return fetchMedia(db, deps, { mediaId: payload.mediaId, eventId });
  };
}

const transcribeMessage = z.object({
  eventId: z.uuid(),
  payload: z.union([
    z.object({ fileId: z.uuid(), ownerModule: z.string().min(1).max(40) }),
    z.object({ mediaId: z.uuid() }),
  ]),
});

/**
 * `telegram.transcribe`: a servable file (`documents.file.scanned.v1`) or a
 * report's stored voice note (`telegram.voice.stored.v1`) to speech-to-text.
 */
export function transcribeHandler(
  db: Db,
  deps: { storage: ObjectStorage; transcriber?: Transcriber },
) {
  return async (job: Pick<Job<unknown>, "data">) => {
    const { eventId, payload } = transcribeMessage.parse(job.data);
    return transcribeVoice(db, deps, { ...payload, eventId });
  };
}

const readyMessage = z.object({ eventId: z.uuid(), payload: z.object({ messageId: z.uuid() }) });

/** `telegram.structure`: a report with its target (and transcript) to suggestions. */
export function structureHandler(
  db: Db,
  deps: { structurer?: FieldReportStructurer; servicing?: ServicingDeps },
) {
  return async (job: Pick<Job<unknown>, "data">) => {
    const { eventId, payload } = readyMessage.parse(job.data);
    return structureMessage(db, deps, { messageId: payload.messageId, eventId });
  };
}

const closedVisit = z.object({ eventId: z.uuid(), payload: z.object({ visitId: z.uuid() }) });

/** `telegram.visit-status`: a closed visit's words to one extra status (bot v2). */
export function visitStatusHandler(db: Db, deps: { structurer?: FieldReportStructurer }) {
  return async (job: Pick<Job<unknown>, "data">) => {
    const { eventId, payload } = closedVisit.parse(job.data);
    return classifyVisit(db, deps, { visitId: payload.visitId, eventId });
  };
}

/** The bot's commands, as Telegram shows them in the menu (ro default, ru). */
export const BOT_COMMANDS = {
  ro: [
    { command: "mylifts", description: "Lifturile mele" },
    { command: "mytasks", description: "Sarcinile mele" },
    { command: "myday", description: "Ziua mea (graficul)" },
    { command: "problems", description: "Lifturi cu probleme" },
    { command: "language", description: "Limba / Язык" },
    { command: "help", description: "Ajutor" },
  ],
  ru: [
    { command: "mylifts", description: "Мои лифты" },
    { command: "mytasks", description: "Мои задачи" },
    { command: "myday", description: "Мой день (график)" },
    { command: "problems", description: "Лифты с проблемами" },
    { command: "language", description: "Язык / Limba" },
    { command: "help", description: "Помощь" },
  ],
} as const;

/**
 * Points Telegram at our webhook, sets the command menu and the "lift.md"
 * button that opens the Mini App at /tg (ADR-066). Each worker start; idempotent.
 */
export async function registerBot(
  gateway: TelegramGateway,
  options: { appUrl: string; secret: string },
): Promise<string> {
  const base = options.appUrl.replace(/\/$/, "");
  const url = `${base}/api/v1/telegram/webhook`;
  await gateway.setWebhook(url, options.secret);
  await gateway.setCommands(BOT_COMMANDS.ro);
  await gateway.setCommands(BOT_COMMANDS.ru, "ru");
  await gateway.setMenuButton("lift.md", `${base}/tg`);
  return url;
}

/** `telegram.understand`: a report's words read before its lift is known, then the bot's question. */
export function understandHandler(db: Db, deps: { understander?: FieldReportStructurer }) {
  return async (job: Pick<Job<unknown>, "data">) => {
    const { eventId, payload } = readyMessage.parse(job.data);
    return understandMessage(db, deps, { messageId: payload.messageId, eventId });
  };
}
