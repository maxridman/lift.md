import { createTranslator } from "next-intl";

import en from "../../../../messages/en.json" with { type: "json" };
import ro from "../../../../messages/ro.json" with { type: "json" };
import ru from "../../../../messages/ru.json" with { type: "json" };

/** The bot answers in Romanian or Russian (F10); English is only a staff locale. */
export type BotLocale = "ro" | "ru" | "en";
const MESSAGES = { ro, ru, en } as const;

/**
 * The reply language: the linked user's CRM locale, else Telegram's
 * language_code (ru, uk and be read Russian), else Romanian.
 */
export function botLocale(
  userLocale: string | null | undefined,
  languageCode?: string | null,
): BotLocale {
  if (userLocale === "ro" || userLocale === "ru" || userLocale === "en") return userLocale;
  const code = (languageCode ?? "").toLowerCase().slice(0, 2);
  if (code === "ru" || code === "uk" || code === "be") return "ru";
  return "ro";
}

export function botText(locale: BotLocale) {
  return createTranslator({ locale, messages: MESSAGES[locale], namespace: "telegramBot" });
}
