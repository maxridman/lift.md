import type { Job } from "pg-boss";
import { z } from "zod";

import type { ObjectStorage } from "@/modules/documents";
import { fetchMedia, processUpdate, sendOutbound, type TelegramGateway } from "@/modules/telegram";
import type { Db } from "@/platform/db/transaction";

const updateMessage = z.object({
  eventId: z.uuid(),
  payload: z.object({ updateId: z.number().int().nonnegative() }),
});
const sendMessage = z.object({ payload: z.object({ outboundId: z.uuid() }) });

/** `telegram.process-update` (ADR-063): one stored webhook update. */
export function processUpdateHandler(db: Db) {
  return async (job: Pick<Job<unknown>, "data">) => {
    const { eventId, payload } = updateMessage.parse(job.data);
    return processUpdate(db, {}, { updateId: payload.updateId, eventId });
  };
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
  deps: { gateway: TelegramGateway; storage: ObjectStorage; maxDownloadBytes: number },
) {
  return async (job: Pick<Job<unknown>, "data">) => {
    const { eventId, payload } = mediaMessage.parse(job.data);
    return fetchMedia(db, deps, { mediaId: payload.mediaId, eventId });
  };
}

/** The bot's commands, as Telegram shows them in the menu (ro default, ru). */
export const BOT_COMMANDS = {
  ro: [
    { command: "mylifts", description: "Lifturile mele" },
    { command: "mytasks", description: "Sarcinile mele" },
    { command: "help", description: "Ajutor" },
  ],
  ru: [
    { command: "mylifts", description: "Мои лифты" },
    { command: "mytasks", description: "Мои задачи" },
    { command: "help", description: "Помощь" },
  ],
} as const;

/** Points Telegram at our webhook and sets the command menu (each worker start; idempotent). */
export async function registerBot(
  gateway: TelegramGateway,
  options: { appUrl: string; secret: string },
): Promise<string> {
  const url = `${options.appUrl.replace(/\/$/, "")}/api/v1/telegram/webhook`;
  await gateway.setWebhook(url, options.secret);
  await gateway.setCommands(BOT_COMMANDS.ro);
  await gateway.setCommands(BOT_COMMANDS.ru, "ru");
  return url;
}
