import { Readable } from "node:stream";

import { Api, GrammyError } from "grammy";

/**
 * Telegram Bot API adapter for the telegram-intake `TelegramGateway` port
 * (structural: integrations import no module), on grammY's `Api` client
 * (ADR-063). `apiRoot` is the cloud API or our local bot-api server (M5
 * phase 5); `fileRoot` serves files (cloud: the file URL; local: the
 * private file sidecar, which takes the token in a header).
 */
type InlineButton = { text: string; data: string } | { text: string; url: string };
type InlineKeyboard = readonly (readonly InlineButton[])[];

export interface BotApiOptions {
  token: string;
  apiRoot?: string;
  fileRoot?: string;
  timeoutMs?: number;
}

/** Each segment escaped on its own, so `?` or `#` in a name can't cut the URL short. */
const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

const button = (b: InlineButton) =>
  "url" in b ? { text: b.text, url: b.url } : { text: b.text, callback_data: b.data };

const markup = (keyboard?: InlineKeyboard) =>
  keyboard
    ? {
        reply_markup: {
          inline_keyboard: keyboard.map((row) => row.map(button)),
        },
      }
    : {};

/**
 * Telegram refused the request for good (the chat is gone, the bot was
 * blocked or removed, the message is malformed): `permanent` tells the
 * caller not to retry. Network errors and 429/5xx are thrown as they are.
 */
/** Telegram's descriptions for a message that can no longer be edited. */
const EDIT_GONE = /message to edit not found|message_id_invalid|message can't be edited/i;

function refusal(error: unknown): never {
  if (error instanceof GrammyError && [400, 403].includes(error.error_code)) {
    throw Object.assign(new Error(`Telegram refused: ${error.error_code}`), { permanent: true });
  }
  throw error;
}

export function createBotApiGateway(options: BotApiOptions) {
  const apiRoot = options.apiRoot ?? "https://api.telegram.org";
  const api = new Api(options.token, { apiRoot, timeoutSeconds: 60 });
  const timeoutMs = options.timeoutMs ?? 10 * 60_000;

  return {
    async sendMessage(
      chatId: number,
      text: string,
      send: { replyTo?: number; keyboard?: InlineKeyboard; silent?: boolean } = {},
    ) {
      const sent = await api
        .sendMessage(chatId, text, {
          ...(send.replyTo
            ? { reply_parameters: { message_id: send.replyTo, allow_sending_without_reply: true } }
            : {}),
          ...markup(send.keyboard),
          link_preview_options: { is_disabled: true },
          ...(send.silent ? { disable_notification: true } : {}),
        })
        .catch(refusal);
      return { messageId: sent.message_id };
    },
    async answerCallback(callbackId: string, text?: string) {
      await api.answerCallbackQuery(callbackId, text ? { text } : {});
    },
    async clearKeyboard(chatId: number, messageId: number) {
      await api.editMessageReplyMarkup(chatId, messageId, {
        reply_markup: { inline_keyboard: [] },
      });
    },
    async editMessage(chatId: number, messageId: number, text: string, keyboard?: InlineKeyboard) {
      await api
        .editMessageText(chatId, messageId, text, {
          reply_markup: {
            inline_keyboard: (keyboard ?? []).map((row) => row.map(button)),
          },
          link_preview_options: { is_disabled: true },
        })
        .catch((error: unknown) => {
          // The card already reads so (a refresh that changed nothing).
          if (error instanceof GrammyError && /not modified/i.test(error.description)) return;
          // The message is gone or too old to edit: the caller posts a new one.
          if (error instanceof GrammyError && EDIT_GONE.test(error.description)) {
            throw Object.assign(new Error("Telegram refused: message gone"), {
              permanent: true,
              gone: true,
            });
          }
          refusal(error);
        });
    },
    async deleteMessage(chatId: number, messageId: number) {
      await api.deleteMessage(chatId, messageId).catch(refusal);
    },
    async setWebhook(url: string, secretToken: string) {
      await api.setWebhook(url, {
        secret_token: secretToken,
        // callback_query: the picker and quick-action buttons (M5 phases 4 and 7).
        allowed_updates: ["message", "callback_query", "my_chat_member"],
        drop_pending_updates: false,
        max_connections: 10,
      });
    },
    async setCommands(
      commands: readonly { command: string; description: string }[],
      languageCode?: string,
    ) {
      await api.setMyCommands(
        [...commands],
        languageCode ? { language_code: languageCode as "ro" } : {},
      );
    },
    async setMenuButton(text: string, url: string) {
      await api.setChatMenuButton({ menu_button: { type: "web_app", text, web_app: { url } } });
    },
    async getFile(fileId: string) {
      const file = await api.getFile(fileId);
      if (!file.file_path) throw new Error("Telegram returned no file path");
      return { path: file.file_path, sizeBytes: file.file_size ?? null };
    },
    async downloadFile(path: string): Promise<AsyncIterable<Uint8Array>> {
      // Local mode answers an absolute path inside its data folder; the sidecar serves it.
      const url = options.fileRoot
        ? `${options.fileRoot.replace(/\/$/, "")}/${encodePath(path.replace(/^\/+/, ""))}`
        : `${apiRoot}/file/bot${options.token}/${encodePath(path)}`;
      const response = await fetch(url, {
        headers: options.fileRoot ? { "X-Bot-Token": options.token } : {},
        signal: AbortSignal.timeout(timeoutMs),
        redirect: "error",
      });
      if (!response.ok || !response.body) {
        throw new Error(`Telegram file download failed with HTTP ${response.status}`);
      }
      return Readable.fromWeb(
        response.body as import("node:stream/web").ReadableStream<Uint8Array>,
      );
    },
  };
}
