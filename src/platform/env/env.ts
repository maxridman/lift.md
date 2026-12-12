import { z } from "zod";

import { parseMasterKeys } from "../crypto/crypto";

/**
 * Server-side environment, validated once at startup. Secrets never appear in
 * error messages: only the names of invalid variables are reported.
 */
const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\/.+/, { message: "must be a postgres:// URL" }),
  ENABLE_UI_PREVIEW: z
    .string()
    .optional()
    .transform((value) => value === "1"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  // Public origin of the app (links in emails, Better Auth base URL, origin checks).
  APP_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.url({ protocol: /^https?$/ }).optional(),
  ),
  // Signs session cookies; at least 32 random characters, different per environment.
  BETTER_AUTH_SECRET: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(32).optional(),
  ),
  // Outgoing mail (worker only): Mailpit locally, production SMTP chosen in Phase 5.
  SMTP_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^smtps?:\/\/.+/, { message: "must be an smtp:// or smtps:// URL" })
      .optional(),
  ),
  MAIL_FROM: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(3).max(200).optional(),
  ),
  // Company directory (ADR-046): the ASP open-data page and the worker's
  // schedule (cron in Europe/Chisinau). An empty schedule turns the run off.
  ASP_REGISTER_PAGE_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .url({ protocol: /^https$/ })
      .default("https://www.asp.gov.md/ro/date-deschise/date-statistice/company"),
  ),
  COMPANYDIR_SYNC_CRON: z
    .string()
    .regex(/^$|^[0-9*,/-]+( [0-9*,/-]+){4}$/, { message: "a five-field cron expression, or empty" })
    .default("0 6 * * *"),
  // `1:<base64 32-byte key>[,2:<key>]` (platform/crypto). Required where secrets
  // are stored or sent, from M1 phase 4; checked again by parseMasterKeys.
  CREDENTIALS_MASTER_KEY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .refine(
        (value) => {
          try {
            parseMasterKeys(value);
            return true;
          } catch {
            return false;
          }
        },
        { message: "version:base64 pairs of 32-byte keys" },
      )
      .optional(),
  ),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = serverEnvSchema.safeParse(source);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((issue) => issue.path.join(".")))];
    throw new Error(`Invalid environment variables: ${names.join(", ")}`);
  }
  return result.data;
}

let cached: ServerEnv | undefined;

export function serverEnv(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}
