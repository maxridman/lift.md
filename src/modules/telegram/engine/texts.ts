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
  /** The language a voice note was spoken in (F10: after the user's and Telegram's). */
  spokenLanguage?: string | null,
): BotLocale {
  if (userLocale === "ro" || userLocale === "ru" || userLocale === "en") return userLocale;
  for (const candidate of [languageCode, spokenLanguage]) {
    const code = (candidate ?? "").toLowerCase().slice(0, 2);
    if (code === "ru" || code === "uk" || code === "be") return "ru";
    if (code === "ro" || code === "mo") return "ro";
  }
  return "ro";
}

/** A linked person's reply language: their /language choice, else Telegram's language_code. */
export function linkLocale(
  link: { botLocale?: string | null; languageCode?: string | null } | null | undefined,
  languageCode?: string | null,
): BotLocale {
  return botLocale(link?.botLocale ?? null, link?.languageCode ?? languageCode);
}

export function botText(locale: BotLocale) {
  return createTranslator({ locale, messages: MESSAGES[locale], namespace: "telegramBot" });
}
