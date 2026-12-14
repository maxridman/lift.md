// Dictionaries and locale helpers for the public site.
import ro from "./ro.json" with { type: "json" };
import ru from "./ru.json" with { type: "json" };
import en from "./en.json" with { type: "json" };

export const LOCALES = ["ro", "ru", "en"];
export const DEFAULT_LOCALE = "ro";
export const DICTIONARIES = { ro, ru, en };

/** Path of the home page in a locale: RO lives at the root. */
export function homePath(lang) {
  return lang === DEFAULT_LOCALE ? "/" : `/${lang}/`;
}

/** The dictionary for a locale; throws on an unknown locale so a typo fails the build. */
export function dict(lang) {
  const d = DICTIONARIES[lang];
  if (!d) throw new Error(`Unknown locale: ${lang}`);
  return d;
}
