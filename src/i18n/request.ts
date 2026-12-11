import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";

import { routing } from "./routing";

// Explicit imports: a template path would also bundle messages/preview/*.json (ADR-030).
const MESSAGES = {
  ro: () => import("../../messages/ro.json"),
  ru: () => import("../../messages/ru.json"),
  en: () => import("../../messages/en.json"),
} as const;

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  return {
    locale,
    timeZone: "Europe/Chisinau",
    messages: (await MESSAGES[locale]()).default,
  };
});
