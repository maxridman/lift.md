import { createAspRegisterSource } from "@/integrations/asp/asp-register-source";
import { createSmtpMailer } from "@/integrations/smtp/smtp-mailer";
import type { RegisterSource } from "@/modules/companydir";
import type { Mailer } from "@/modules/notifications";
import { createSecretBox, parseMasterKeys, type SecretBox } from "@/platform/crypto";
import type { ServerEnv } from "@/platform/env";

/**
 * Wires ports to adapters from the environment (docs/ARCHITECTURE.md
 * section 4.3). The only place that imports src/integrations.
 */
export function mailerFromEnv(env: ServerEnv): Mailer & { close(): void } {
  if (!env.SMTP_URL || !env.MAIL_FROM) throw new Error("SMTP_URL and MAIL_FROM are required");
  return createSmtpMailer({ url: env.SMTP_URL, from: env.MAIL_FROM });
}

export function secretBoxFromEnv(env: ServerEnv): SecretBox {
  if (!env.CREDENTIALS_MASTER_KEY) throw new Error("CREDENTIALS_MASTER_KEY is required");
  return createSecretBox(parseMasterKeys(env.CREDENTIALS_MASTER_KEY));
}

/** The ASP open-data page; only its own host may be fetched (ADR-046). */
export function registerSourceFromEnv(env: ServerEnv): RegisterSource {
  return createAspRegisterSource({
    pageUrl: env.ASP_REGISTER_PAGE_URL,
    allowedHosts: [new URL(env.ASP_REGISTER_PAGE_URL).hostname],
  });
}
