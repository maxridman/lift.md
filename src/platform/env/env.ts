import { z } from "zod";

import { parseMasterKeys } from "../crypto/crypto";
import { CLIENT_IP_HEADERS } from "../http/client-ip";

/** Field ranges of a five-field cron expression: minute, hour, day of month, month, day of week (0 and 7 are Sunday). */
const CRON_FIELDS = [
  { name: "minute", min: 0, max: 59 },
  { name: "hour", min: 0, max: 23 },
  { name: "day of month", min: 1, max: 31 },
  { name: "month", min: 1, max: 12 },
  { name: "day of week", min: 0, max: 7 },
] as const;

const CRON_ITEM = /^(\*|(\d{1,2})(?:-(\d{1,2}))?)(?:\/(\d{1,2}))?$/;

/**
 * Checks a five-field cron expression (numbers, `*`, ranges `a-b`, steps
 * `/n` and lists `a,b`; no names) and that it runs at most hourly: the
 * minute field must be one number. Answers null when it is fine, else what
 * is wrong (never the value itself).
 */
export function cronProblem(expression: string): string | null {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) return "a five-field cron expression, or empty";
  for (const [i, field] of fields.entries()) {
    const { name, min, max } = CRON_FIELDS[i]!;
    for (const item of field.split(",")) {
      const m = CRON_ITEM.exec(item);
      if (!m) return `the ${name} field is not a number, *, range, step or list`;
      const from = m[2] === undefined ? min : Number(m[2]);
      const to = m[3] === undefined ? (m[2] === undefined ? max : from) : Number(m[3]);
      if (from < min || to > max || from > to) return `the ${name} field is outside ${min}-${max}`;
      if (m[4] !== undefined && (Number(m[4]) < 1 || Number(m[4]) > max))
        return `the ${name} field has a step outside 1-${max}`;
    }
  }
  if (!/^\d{1,2}$/.test(fields[0]!))
    return "runs more often than hourly: give the minute as one number";
  return null;
}

/**
 * Server-side environment, validated once at startup. Secrets never appear in
 * error messages: only the names of invalid variables are reported.
 */
const serverEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    DATABASE_URL: z
      .string()
      .regex(/^postgres(ql)?:\/\/.+/, { message: "must be a postgres:// URL" }),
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
    // The header the reverse proxy puts the client address in: x-forwarded-for (Caddy,
    // default) or x-real-ip (Railway's edge). Rate limits and session records use it.
    CLIENT_IP_HEADER: z.enum(CLIENT_IP_HEADERS).default("x-forwarded-for"),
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
    // Object storage (S3 API): RustFS locally (ADR-038), production storage chosen in Phase 5.
    // Private bucket: the browser gets short-lived presigned URLs after the app's own permission check.
    S3_ENDPOINT: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.url({ protocol: /^https?$/ }).optional(),
    ),
    // The storage address as the browser sees it (direct uploads and downloads, ADR-022): the
    // app may reach the storage by an internal name. Defaults to S3_ENDPOINT. Allowed in the CSP.
    S3_PUBLIC_ENDPOINT: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.url({ protocol: /^https?$/ }).optional(),
    ),
    S3_REGION: z.string().min(1).max(40).default("us-east-1"),
    S3_BUCKET: z
      .string()
      .regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, { message: "must be a valid bucket name" })
      .default("lift-files"),
    S3_ACCESS_KEY: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().min(3).optional(),
    ),
    S3_SECRET_KEY: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().min(8).optional(),
    ),
    // HTML to PDF (QR label sheets from M1 phase 11, statements in M2). Internal only.
    GOTENBERG_URL: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.url({ protocol: /^https?$/ }).optional(),
    ),
    // ClamAV clamd (M5, ADR-063), worker only, private network: tcp://host:3310. Unset means
    // no scanning: new files are marked `skipped` as before M5.
    CLAMD_URL: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z
        .string()
        .regex(/^tcp:\/\/[^/\s]+:\d{1,5}$/, { message: "must be tcp://host:port" })
        .optional(),
    ),
    // Telegram bot (M5, ADR-063). The token is for app and worker; unset means the bot is off.
    // The webhook secret (Telegram's secret_token) is checked on every webhook call; without
    // it the webhook answers 404.
    TELEGRAM_BOT_TOKEN: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z
        .string()
        .regex(/^[0-9]{5,16}:[A-Za-z0-9_-]{30,64}$/, { message: "must be a bot token" })
        .optional(),
    ),
    TELEGRAM_WEBHOOK_SECRET: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z
        .string()
        .regex(/^[A-Za-z0-9_-]{32,256}$/, { message: "32-256 of A-Z a-z 0-9 _ -" })
        .optional(),
    ),
    // The bot's @username without the @, for the profile's deep link (t.me/<bot>?start=<code>).
    TELEGRAM_BOT_USERNAME: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z
        .string()
        .regex(/^[A-Za-z0-9_]{5,32}$/, { message: "the bot's username without @" })
        .optional(),
    ),
    // Our own telegram-bot-api server (M5 phase 5, docker/telegram-bot-api) on the private
    // network, and its file endpoint: files up to 200 MB instead of the cloud's 20 MB. Both
    // unset means the cloud API. Before switching, the bot must log out of the cloud once.
    TELEGRAM_API_ROOT: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.url({ protocol: /^https?$/ }).optional(),
    ),
    TELEGRAM_FILE_ROOT: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.url({ protocol: /^https?$/ }).optional(),
    ),
    // Speech to text and structuring of field reports (M5 phase 6, ADR-063), worker only.
    // Unset key: voice notes are not transcribed / reports are not sorted (the office reads them).
    ELEVENLABS_API_KEY: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().min(16).max(200).optional(),
    ),
    ELEVENLABS_STT_MODEL: z
      .string()
      .regex(/^[a-z0-9_]{3,40}$/)
      .default("scribe_v2"),
    ANTHROPIC_API_KEY: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().min(16).max(300).optional(),
    ),
    ANTHROPIC_MODEL: z
      .string()
      .regex(/^claude-[a-z0-9-]{3,60}$/)
      .default("claude-sonnet-5-5"),
    // Origin printed in QR stickers (ADR-037). A printed sticker can't change, so this is
    // fixed before the first real print; https only, no path.
    QR_BASE_URL: z
      .url({ protocol: /^https?$/ })
      .refine((value) => new URL(value).pathname === "/", { message: "origin only, no path" })
      .default("https://qr.lift.md"),
    // lift.md's service phone, printed on stickers and shown to a logged-out scan.
    SERVICE_PHONE: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z
        .string()
        .regex(/^\+?[0-9 ()-]{6,20}$/, { message: "a phone number" })
        .optional(),
    ),
    // Company directory (ADR-046, ADR-062): the ASP open-data page and the worker's
    // schedule (cron in Europe/Chisinau). An empty schedule turns the run off.
    ASP_REGISTER_PAGE_URL: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z
        .url({ protocol: /^https$/ })
        // Pinned (SSRF guard): the worker fetches only this host; see registerSourceFromEnv.
        .refine((value) => new URL(value).hostname === "www.asp.gov.md", {
          message: "must be on www.asp.gov.md",
        })
        .default("https://www.asp.gov.md/ro/date-deschise/date-statistice/company"),
    ),
    COMPANYDIR_SYNC_CRON: z
      .string()
      .superRefine((value, ctx) => {
        const problem = value === "" ? null : cronProblem(value);
        if (problem) ctx.addIssue({ code: "custom", message: problem });
      })
      .default("0 6 * * *"),
    // e-Factura (ADR-054): `soap` talks to SFS with the API user saved in the app;
    // `fake` is an in-memory stand-in for local demos and tests, shown as such in the UI.
    EFACTURA_GATEWAY: z.enum(["soap", "fake"]).default("soap"),
    // `1` lets a production build run the fake (the Railway demo); refused otherwise.
    EFACTURA_ALLOW_FAKE: z.enum(["0", "1"]).default("0"),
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
  })
  .refine(
    (env) =>
      env.EFACTURA_GATEWAY !== "fake" ||
      env.NODE_ENV !== "production" ||
      env.EFACTURA_ALLOW_FAKE === "1",
    { path: ["EFACTURA_GATEWAY"], message: "fake in production needs EFACTURA_ALLOW_FAKE=1" },
  );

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
