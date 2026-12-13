import type { ChatRow } from "../db/chats";
import { type LinkRow, setBotLocale } from "../db/links";
import { botText, linkLocale } from "../engine/texts";
import type { TgMessage, TgUpdate, TgUser } from "../schemas";
import { queueMessage } from "./outbound";
import type { IntakeStep } from "./sender";

/**
 * `/language` (also `/limba`, `/lang`; M5 phase 10, F10): the person picks the
 * bot's reply language with a button; it is kept on their link and wins over
 * Telegram's own language. A personal preference, so not audited (as the
 * CRM's own UI preferences).
 */
const CHOICES = [
  { locale: "ro", label: "🇲🇩 Română" },
  { locale: "ru", label: "🇷🇺 Русский" },
] as const;

export function isLanguageData(data: string | undefined): boolean {
  return data === "g:ro" || data === "g:ru";
}

export async function askLanguage(
  step: IntakeStep,
  message: TgMessage,
  link: LinkRow,
  from: TgUser,
): Promise<"language"> {
  const t = botText(linkLocale(link, from.language_code));
  await queueMessage(step.tx, {
    cause: ["language", message.chat.id, message.message_id],
    tgChatId: message.chat.id,
    replyTo: message.message_id,
    text: t("languageAsk"),
    keyboard: [CHOICES.map((c) => ({ text: c.label, data: `g:${c.locale}` }))],
  });
  return "language";
}

export async function chooseLanguage(
  step: IntakeStep,
  chat: ChatRow,
  callback: NonNullable<TgUpdate["callback_query"]>,
  link: LinkRow,
): Promise<"language"> {
  const locale = callback.data === "g:ru" ? "ru" : "ro";
  await setBotLocale(step.tx, link.id, locale);
  await queueMessage(step.tx, {
    cause: ["cb", callback.id],
    tgChatId: chat.tgChatId,
    text: botText(locale)("languageSet"),
    callbackId: callback.id,
    ...(callback.message?.message_id ? { clearMessageId: callback.message.message_id } : {}),
  });
  return "language";
}
