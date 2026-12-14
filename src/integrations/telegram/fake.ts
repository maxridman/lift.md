/**
 * Fake for the telegram-intake `TelegramGateway` port: records what the bot
 * sent; files are served from an in-memory map.
 */
type InlineKeyboard = readonly (readonly { text: string; data: string }[])[];

export interface SentMessage {
  chatId: number;
  text: string;
  replyTo?: number;
  keyboard?: InlineKeyboard;
  messageId: number;
  /** An edit of an earlier message (a visit's live card), recorded as its new state. */
  edited?: true;
}

export function createFakeTelegram() {
  const sent: SentMessage[] = [];
  const answered: { callbackId: string; text?: string }[] = [];
  const cleared: { chatId: number; messageId: number }[] = [];
  const deleted: { chatId: number; messageId: number }[] = [];
  const files = new Map<string, Uint8Array>();
  const webhooks: { url: string; secretToken: string }[] = [];
  const commands: { languageCode?: string; commands: { command: string }[] }[] = [];
  const menuButtons: { text: string; url: string }[] = [];
  let nextId = 1000;
  let failNext: "transient" | "permanent" | false = false;
  return {
    sent,
    answered,
    cleared,
    deleted,
    files,
    webhooks,
    commands,
    menuButtons,
    /** The next send fails: "transient" (retry) or "permanent" (the bot was blocked). */
    failNextSend(kind: "transient" | "permanent" = "transient") {
      failNext = kind;
    },
    async sendMessage(
      chatId: number,
      text: string,
      options: { replyTo?: number; keyboard?: InlineKeyboard } = {},
    ) {
      if (failNext) {
        const kind = failNext;
        failNext = false;
        if (kind === "permanent") {
          throw Object.assign(new Error("Telegram refused: 403"), { permanent: true });
        }
        throw new Error("Telegram unavailable");
      }
      nextId += 1;
      sent.push({ chatId, text, ...options, messageId: nextId });
      return { messageId: nextId };
    },
    async answerCallback(callbackId: string, text?: string) {
      answered.push({ callbackId, ...(text ? { text } : {}) });
    },
    async clearKeyboard(chatId: number, messageId: number) {
      cleared.push({ chatId, messageId });
    },
    async editMessage(chatId: number, messageId: number, text: string, keyboard?: InlineKeyboard) {
      if (deleted.some((d) => d.chatId === chatId && d.messageId === messageId)) {
        throw Object.assign(new Error("Telegram refused: message gone"), {
          permanent: true,
          gone: true,
        });
      }
      sent.push({ chatId, text, ...(keyboard ? { keyboard } : {}), messageId, edited: true });
    },
    async deleteMessage(chatId: number, messageId: number) {
      deleted.push({ chatId, messageId });
    },
    async setWebhook(url: string, secretToken: string) {
      webhooks.push({ url, secretToken });
    },
    async setCommands(
      list: readonly { command: string; description: string }[],
      languageCode?: string,
    ) {
      commands.push({ ...(languageCode ? { languageCode } : {}), commands: [...list] });
    },
    async setMenuButton(text: string, url: string) {
      menuButtons.push({ text, url });
    },
    async getFile(fileId: string) {
      const bytes = files.get(fileId);
      if (!bytes) throw new Error("file not found");
      return { path: `files/${fileId}`, sizeBytes: bytes.byteLength };
    },
    async downloadFile(path: string): Promise<AsyncIterable<Uint8Array>> {
      const bytes = files.get(path.replace(/^files\//, ""));
      if (!bytes) throw new Error("file not found");
      return (async function* () {
        yield bytes;
      })();
    },
  };
}
