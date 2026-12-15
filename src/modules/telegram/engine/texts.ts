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

/**
 * Russian typed in Latin letters, as technicians write it (Max's group
 * screenshots, 2026-12-14): one of these words makes a Latin message Russian.
 */
const RUSSIAN_IN_LATIN = new Set([
  "rabotaet",
  "rabotaiet",
  "rabotayut",
  "rabotaiut",
  "stoit",
  "sveta",
  "zastryal",
  "zastrial",
  "zastryali",
  "zastriali",
  "slomalsya",
  "slomalsia",
  "sloman",
  "zakazat",
  "nuzhno",
  "nado",
  "pochinil",
  "pochinili",
  "sdelal",
  "sdelali",
  "gotovo",
  "segodnya",
  "segodnia",
  "zavtra",
  "knopka",
  "evakuaciya",
  "evakuatsiya",
]);
/** Fewer letters than this say nothing about the language ("ok", a lift code). */
const MIN_LETTERS = 4;

/**
 * The language a message is written or spoken in (CRM revision 2 T1, Max
 * 2026-12-15: answer each request in its own language): Cyrillic is
 * Russian, Latin is Romanian unless it is Russian typed in Latin letters;
 * too few letters fall back to the voice note's language, else null (the
 * person's /language choice then decides).
 */
export function wordsLocale(text: string, spokenLanguage?: string | null): "ro" | "ru" | null {
  const words = text.replace(/https?:\/\/\S+/giu, " ").replace(/\bL-?\d+\b/giu, " ");
  const cyrillic = (words.match(/\p{Script=Cyrillic}/gu) ?? []).length;
  const latin = (words.match(/\p{Script=Latin}/gu) ?? []).length;
  if (cyrillic >= MIN_LETTERS && cyrillic >= latin) return "ru";
  if (latin >= MIN_LETTERS) {
    const tokens = words
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .split(/[^\p{L}]+/u);
    return tokens.some((w) => RUSSIAN_IN_LATIN.has(w)) ? "ru" : "ro";
  }
  const spoken = (spokenLanguage ?? "").toLowerCase();
  if (/^(ru|rus|uk|ukr|be|bel)/.test(spoken)) return "ru";
  if (/^(ro|ron|rum|mo|mol)/.test(spoken)) return "ro";
  return null;
}

export function botText(locale: BotLocale) {
  return createTranslator({ locale, messages: MESSAGES[locale], namespace: "telegramBot" });
}
