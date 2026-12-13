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
  "identity.two_factor_code": "twoFactorCode",
} as const;
export type AuthTemplate = keyof typeof AUTH_TEMPLATES;
export type EmailLocale = "ro" | "ru" | "en";

/** Templates whose secret is a one-time sign-in code, not a link (Phase 5, 2FA by email). */
export const CODE_TEMPLATES: ReadonlySet<AuthTemplate> = new Set(["identity.two_factor_code"]);

export type AuthEmailValues = { link: string; hours: number } | { code: string; minutes: number };

const MESSAGES = { ro, ru, en } as const;

export function renderAuthEmail(
  template: AuthTemplate,
  locale: EmailLocale,
  values: AuthEmailValues,
): { subject: string; text: string } {
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: "emails" });
  const key = AUTH_TEMPLATES[template];
  // A code email says to ignore it and never share the code; a link email says nothing changes.
  const footer = "code" in values ? t("ignoreCode") : t("ignore");
  const text = [t(`${key}.body`, values), footer, `— ${t("signature")}`].join("\n\n");
  return { subject: t(`${key}.subject`), text };
}

/**
 * Sign-in and phone-check codes by SMS (Phase 5, ADR-069). Each fits one billed
 * segment: Romanian without diacritics stays in the GSM 7-bit set (160
 * characters), Russian stays under 70.
 */
export const SMS_TEMPLATES = {
  "identity.two_factor_code": "twoFactorCode",
  "identity.phone_check_code": "phoneCheckCode",
} as const;
export type SmsTemplate = keyof typeof SMS_TEMPLATES;

export function isSmsTemplate(template: string): template is SmsTemplate {
  return Object.hasOwn(SMS_TEMPLATES, template);
}

export function renderAuthSms(
  template: SmsTemplate,
  locale: EmailLocale,
  values: { code: string; minutes: number },
): string {
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: "sms" });
  return t(SMS_TEMPLATES[template], values);
}
