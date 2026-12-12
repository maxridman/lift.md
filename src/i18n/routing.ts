import { defineRouting } from "next-intl/routing";

/** ro is the default; ru and en per ADR-026. */
export const locales = ["ro", "ru", "en"] as const;
export type Locale = (typeof locales)[number];

export const routing = defineRouting({
  locales,
  defaultLocale: "ro",
  localePrefix: "always",
  // Persisted language preference (docs/FRONTEND-ARCHITECTURE.md section 7).
  localeCookie: { name: "ui-locale", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" },
});

/** Intl locale tags with Moldova conventions (ADR-026). */
export const intlLocale: Record<Locale, string> = {
  ro: "ro-MD",
  ru: "ru-MD",
  en: "en-MD",
};

/** Each language's own name, for language pickers. */
export const localeNames: Record<Locale, string> = { ro: "Română", ru: "Русский", en: "English" };
