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
    // Which deployment this is (Phase 5). NODE_ENV=production is also the staging build,
    // so only APP_ENV=production switches on the production rules below.
    APP_ENV: z.enum(["local", "staging", "production"]).default("local"),
    DATABASE_URL: z
      .string()
      .regex(/^postgres(ql)?:\/\/.+/, { message: "must be a postgres:// URL" }),
    // Migrate only (Phase 5, DATABASE.md section 10): the owner's URL, so app and worker can
    // connect as the app login in DATABASE_URL. Unset: migrate uses DATABASE_URL (local dev).
    DATABASE_MIGRATE_URL: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z
        .string()
        .regex(/^postgres(ql)?:\/\/.+/, { message: "must be a postgres:// URL" })
        .optional(),
    ),
    // Migrate only: when the password is set, migrate creates the app login (a member of
    // lift_app, no other powers) or sets its password, on every run (platform/db/app-login).
    DATABASE_APP_LOGIN: z
      .string()
      .regex(/^[a-z][a-z0-9_]{2,62}$/, { message: "lowercase letters, digits or _" })
      .default("lift_app_login"),
    DATABASE_APP_PASSWORD: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().min(24).optional(),
    ),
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
    // The off-site backup archive, read-only (ADR-096, Administration > Backups): Cloudflare R2
    // in production. A token with Object Read only on the backup bucket: the app can list and
    // presign downloads of the sealed dumps, never write or delete. All four unset: no page data.
    BACKUP_ARCHIVE_S3_ENDPOINT: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.url({ protocol: /^https?$/ }).optional(),
    ),
    BACKUP_ARCHIVE_S3_BUCKET: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z
        .string()
        .regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, { message: "must be a valid bucket name" })
        .optional(),
    ),
    BACKUP_ARCHIVE_S3_ACCESS_KEY: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().min(3).optional(),
    ),
    BACKUP_ARCHIVE_S3_SECRET_KEY: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().min(8).optional(),
    ),
    // Same value as the backup job's BACKUP_PREFIX: the environment's folder in the archive.
    BACKUP_PREFIX: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z
        .string()
        .regex(/^[a-z][a-z0-9-]{1,30}$/, { message: "lower-case letters, digits and dashes" })
        .optional(),
    ),
    // Background map styles, light and dark (ADR-071, `@/platform/map`): an https URL or a
    // same-origin path. Unset uses OpenFreeMap's public styles; their origins join the CSP.
    MAP_STYLE_LIGHT_URL: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.union([z.url({ protocol: /^https?$/ }), z.string().regex(/^\/[\w./-]*$/)]).optional(),
    ),
    MAP_STYLE_DARK_URL: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.union([z.url({ protocol: /^https?$/ }), z.string().regex(/^\/[\w./-]*$/)]).optional(),
    ),
    // The self-hosted map of Moldova (ADR-071 phase 6): object key of the .pmtiles file in
    // S3_BUCKET. Set, the maps use /api/v1/map/style/{light,dark}; unset, OpenFreeMap.
    MAP_TILES_KEY: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z
        .string()
        .regex(/^(?!.*\.\.)[\w][\w./-]{0,199}\.pmtiles$/)
        .optional(),
    ),
    // Address lookup for "Find missing pins" (ADR-071), worker only. Unset uses the public
    // Nominatim server (one request a second); a self-hosted Nominatim can replace it.
    GEOCODER_URL: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.url({ protocol: /^https?$/ }).optional(),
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
    // Push notifications (ADR-119): this environment's own key pair (`pnpm push:keys`) and an
    // address of the CRM the push services can see, never a person's email. All three or none:
    // unset, pushes are not offered. New keys mean every device is turned on again.
    VAPID_PUBLIC_KEY: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z
        .string()
        .regex(/^B[A-Za-z0-9_-]{86}$/, { message: "a VAPID public key" })
        .optional(),
    ),
    // Worker only.
    VAPID_PRIVATE_KEY: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z
        .string()
        .regex(/^[A-Za-z0-9_-]{43}$/, { message: "a VAPID private key" })
        .optional(),
    ),
    VAPID_SUBJECT: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.url({ protocol: /^https$/ }).optional(),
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
    // The assistant's voice (ADR-105 step 4): the key also needs the text-to-speech right.
    ELEVENLABS_TTS_MODEL: z
      .string()
      .regex(/^[a-z0-9_]{3,40}$/)
      .default("eleven_flash_v2_5"),
    // "Jade", a woman's voice. ElevenLabs switches off its older stock voices after 2026-12-31.
    ELEVENLABS_VOICE_ID: z
      .string()
      .regex(/^[A-Za-z0-9]{10,40}$/)
      .default("g7LVvkPWALzPxOQbF6OE"),
    // Only for tests: a stand-in for api.elevenlabs.io. Leave unset everywhere else.
    ELEVENLABS_BASE_URL: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.url().optional(),
    ),
    ANTHROPIC_API_KEY: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().min(16).max(300).optional(),
    ),
    ANTHROPIC_MODEL: z
      .string()
      .regex(/^claude-[a-z0-9-]{3,60}$/)
      .default("claude-sonnet-5-5"),
    // The CRM assistant's model (ADR-105); one with a price in the assistant module's cost table.
    ANTHROPIC_ASSISTANT_MODEL: z
      .string()
      .regex(/^claude-[a-z0-9-]{3,60}$/)
      .default("claude-sonnet-5-6"),
    // Only for tests: a stand-in for api.anthropic.com. Leave unset everywhere else.
    ANTHROPIC_BASE_URL: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.url().optional(),
    ),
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
    // Print gateway in the worker (ADR-072): the port Zebra printers (and the demo
    // printer, over loopback) connect to. 0 turns it off.
    PRINT_GATEWAY_PORT: z.preprocess(
      (value) => (value === "" || value === undefined ? undefined : Number(value)),
      z.number().int().min(0).max(65535).default(8080),
    ),
    // The address a Zebra is given in its Weblink settings (ADR-072), shown on the
    // Printers page, e.g. wss://print.lift.md/weblink. Unset until the worker has a domain.
    PRINT_GATEWAY_PUBLIC_URL: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.url({ protocol: /^wss$/ }).optional(),
    ),
    // The voice service (ADR-123): the port it listens on, and the public address ElevenLabs
    // connects to, e.g. wss://voice.lift.md/call. Without the address nobody can call.
    VOICE_PORT: z.preprocess(
      (value) => (value === "" || value === undefined ? undefined : Number(value)),
      z.number().int().min(0).max(65535).default(8090),
    ),
    VOICE_PUBLIC_URL: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.url({ protocol: /^wss$/ }).optional(),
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
    // Nightly purge of Files' bin (ADR-111), worker only: `on` deletes what has been in it
    // for 30 days, for good; `count` only logs how much that is.
    FILES_BIN_PURGE: z.enum(["count", "on"]).default("count"),
    // Exchange rates (ADR-107): the worker reads www.bnm.md once a day (public, no key).
    EXCHANGE_RATE_FEED: z.enum(["off", "bnm"]).default("bnm"),
    // FinComBank's rates through allratestoday.com (ADR-110), worker only.
    // Unset key: accounting types them.
    ALLRATESTODAY_API_KEY: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z
        .string()
        .trim()
        .regex(/^[\x21-\x7e]{16,200}$/)
        .optional(),
    ),
    // Public tenders (ADR-095): `mtender` reads public.mtender.gov.md once a day;
    // `fake` serves recorded processes (local demos, e2e); `off` runs nothing.
    TENDER_FEED: z.enum(["off", "mtender", "fake"]).default("off"),
    // Max 2026-12-19: once a day. Empty switches the schedule off ("Run Now" still works).
    TENDERS_SYNC_CRON: z
      .string()
      .superRefine((value, ctx) => {
        const problem = value === "" ? null : cronProblem(value);
        if (problem) ctx.addIssue({ code: "custom", message: problem });
      })
      .default("0 7 * * *"),
    // e-Factura (ADR-054): `soap` talks to SFS with the API user saved in the app;
    // `fake` is an in-memory stand-in for local demos and tests, shown as such in the UI.
    EFACTURA_GATEWAY: z.enum(["soap", "fake"]).default("soap"),
    // `1` lets a production build run the fake (the Railway demo); refused otherwise.
    EFACTURA_ALLOW_FAKE: z.enum(["0", "1"]).default("0"),
    // Where mailboxes can be connected (ADR-065, ADR-112): `gmail` uses the Google
    // OAuth client below, `zoho` an app password per mailbox, `gmail,zoho` both;
    // `fake` keeps both in memory for local demos and tests (shown as such); `off`
    // hides connecting. The client id and secret are set only in Railway.
    MAIL_GATEWAY: z.enum(["off", "gmail", "zoho", "gmail,zoho", "fake"]).default("off"),
    // `1` lets a production build run the fake mail gateway (the Railway demo).
    MAIL_ALLOW_FAKE: z.enum(["0", "1"]).default("0"),
    GOOGLE_OAUTH_CLIENT_ID: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z
        .string()
        .regex(/^[0-9a-z-]+\.apps\.googleusercontent\.com$/, {
          message: "a Google OAuth web client id",
        })
        .optional(),
    ),
    GOOGLE_OAUTH_CLIENT_SECRET: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().min(10).max(200).optional(),
    ),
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
  )
  .refine(
    (env) =>
      env.MAIL_GATEWAY !== "fake" || env.NODE_ENV !== "production" || env.MAIL_ALLOW_FAKE === "1",
    { path: ["MAIL_GATEWAY"], message: "fake in production needs MAIL_ALLOW_FAKE=1" },
  )
  .refine(
    (env) =>
      !env.MAIL_GATEWAY.includes("gmail") ||
      (env.GOOGLE_OAUTH_CLIENT_ID !== undefined &&
        env.GOOGLE_OAUTH_CLIENT_SECRET !== undefined &&
        env.CREDENTIALS_MASTER_KEY !== undefined),
    {
      path: ["MAIL_GATEWAY"],
      message:
        "gmail needs GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET and CREDENTIALS_MASTER_KEY",
    },
  )
  .refine((env) => env.MAIL_GATEWAY !== "zoho" || env.CREDENTIALS_MASTER_KEY !== undefined, {
    path: ["MAIL_GATEWAY"],
    message: "zoho needs CREDENTIALS_MASTER_KEY",
  })
  .superRefine((env, ctx) => {
    if (env.APP_ENV !== "production") return;
    for (const [name, problem] of productionProblems(env)) {
      ctx.addIssue({ code: "custom", path: [name], message: problem });
    }
  });

/** Values that belong to a laptop or the demo: .env.example and docker/compose.yml. */
const EXAMPLE_VALUES = new Set(["lift-local", "lift-local-secret", "minioadmin", "rustfsadmin"]);
const LOCAL_MAIL_HOSTS = new Set(["mailpit", "localhost", "127.0.0.1", "::1"]);

function isHttps(url: string | undefined): boolean {
  return !!url && new URL(url).protocol === "https:";
}

function userOf(url: string): string {
  try {
    return decodeURIComponent(new URL(url).username);
  } catch {
    return "";
  }
}

/**
 * APP_ENV=production refuses to start on anything that belongs to a demo or
 * a laptop (Phase 5 plan, scope 4). Messages never carry a value.
 */
function productionProblems(env: ServerEnv): [string, string][] {
  const problems: [string, string][] = [];
  const need = (ok: boolean, name: string, message: string) => {
    if (!ok) problems.push([name, message]);
  };
  need(isHttps(env.APP_URL), "APP_URL", "https origin required in production");
  need(isHttps(env.QR_BASE_URL), "QR_BASE_URL", "https required in production");
  need(!!env.BETTER_AUTH_SECRET, "BETTER_AUTH_SECRET", "required in production");
  need(!!env.CREDENTIALS_MASTER_KEY, "CREDENTIALS_MASTER_KEY", "required in production");
  need(!!env.MAIL_FROM, "MAIL_FROM", "required in production");
  need(
    !!env.SMTP_URL && !LOCAL_MAIL_HOSTS.has(new URL(env.SMTP_URL).hostname),
    "SMTP_URL",
    "a real mail relay, not Mailpit, in production",
  );
  need(env.EFACTURA_GATEWAY === "soap", "EFACTURA_GATEWAY", "the fake is refused in production");
  need(!!env.S3_ENDPOINT, "S3_ENDPOINT", "required in production");
  need(
    !!env.S3_ACCESS_KEY && !EXAMPLE_VALUES.has(env.S3_ACCESS_KEY),
    "S3_ACCESS_KEY",
    "a real key, not the example, in production",
  );
  need(
    !!env.S3_SECRET_KEY && !EXAMPLE_VALUES.has(env.S3_SECRET_KEY),
    "S3_SECRET_KEY",
    "a real key, not the example, in production",
  );
  need(!!env.GOTENBERG_URL, "GOTENBERG_URL", "required in production");
  need(!env.ANTHROPIC_BASE_URL, "ANTHROPIC_BASE_URL", "only for tests: unset it in production");
  need(!env.ELEVENLABS_BASE_URL, "ELEVENLABS_BASE_URL", "only for tests: unset it in production");
  need(!env.ENABLE_UI_PREVIEW, "ENABLE_UI_PREVIEW", "the UI preview is off in production");
  // App and worker connect as the app login (DATABASE.md section 10); the owner only migrates.
  need(
    userOf(env.DATABASE_URL) === env.DATABASE_APP_LOGIN,
    "DATABASE_URL",
    "must connect as DATABASE_APP_LOGIN in production",
  );
  return problems;
}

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
