import { createTranslator } from "next-intl";

import en from "../../../../messages/en.json" with { type: "json" };
import ro from "../../../../messages/ro.json" with { type: "json" };
import ru from "../../../../messages/ru.json" with { type: "json" };

/**
 * Plain-text auth emails, rendered in the worker from the same next-intl
 * catalogs as the UI. Plain text only: no HTML, so nothing in a link or name
 * can inject markup.
 */
export const AUTH_TEMPLATES = {
  "identity.set_password": "setPassword",
  "identity.reset_password": "resetPassword",
} as const;
export type AuthTemplate = keyof typeof AUTH_TEMPLATES;
export type EmailLocale = "ro" | "ru" | "en";

const MESSAGES = { ro, ru, en } as const;

export function renderAuthEmail(
  template: AuthTemplate,
  locale: EmailLocale,
  values: { link: string; hours: number },
): { subject: string; text: string } {
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: "emails" });
  const key = AUTH_TEMPLATES[template];
  const text = [t(`${key}.body`, values), t("ignore"), `— ${t("signature")}`].join("\n\n");
  return { subject: t(`${key}.subject`), text };
}
