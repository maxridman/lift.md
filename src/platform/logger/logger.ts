import pino, { type DestinationStream, type Logger } from "pino";

/**
 * JSON logs to stdout (docs/SECURITY.md section 8, logging hygiene). Secret
 * fields are removed at any depth up to four levels, including inside
 * serialized errors. Personal data is not logged on purpose; IBANs that must
 * appear go through maskIban.
 */
const SECRET_KEYS = [
  "password",
  "Authorization",
  "Cookie",
  "x-api-key",
  "api_key",
  "access_token",
  "refresh_token",
  "client_secret",
  "secret_ciphertext",
  "nonce",
  "newPassword",
  "currentPassword",
  "token",
  "accessToken",
  "refreshToken",
  "secret",
  "apiKey",
  "authorization",
  "cookie",
  "set-cookie",
  "ciphertext",
  "credentials",
];

function redactPaths(): string[] {
  const paths: string[] = [];
  for (const key of SECRET_KEYS) {
    const bracketed = !/^[A-Za-z_$][\w$]*$/.test(key);
    const leaf = bracketed ? `["${key}"]` : key;
    const under = (prefix: string) => (bracketed ? `${prefix}${leaf}` : `${prefix}.${leaf}`);
    paths.push(leaf, under("*"), under("*.*"), under("*.*.*"));
  }
  return paths;
}

/**
 * Errors keep only name, message, code and stack (and the same for their
 * cause). Drizzle puts bound parameters into the message ("params: ..."),
 * which can hold passwords or ciphertext, so that part is cut everywhere.
 */
function scrub(text: string): string {
  return text.replace(/\nparams: [\s\S]*?(?=\n\s+at |$)/, "\nparams: [redacted]");
}

function serializeError(error: unknown, depth = 0): unknown {
  if (!(error instanceof Error)) return error;
  const code = (error as { code?: unknown }).code;
  return {
    type: error.name,
    message: scrub(error.message),
    ...(typeof code === "string" ? { code } : {}),
    ...(error.stack ? { stack: scrub(error.stack) } : {}),
    ...(error.cause !== undefined && depth < 3
      ? { cause: serializeError(error.cause, depth + 1) }
      : {}),
  };
}

export type { Logger };

export function createLogger(
  options: { level?: string; destination?: DestinationStream } = {},
): Logger {
  return pino(
    {
      level: options.level ?? "info",
      base: { service: "lift-ops" },
      redact: { paths: redactPaths(), remove: true },
      serializers: { err: (error: unknown) => serializeError(error) },
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    options.destination,
  );
}

let shared: Logger | undefined;

/** The process logger; level from LOG_LEVEL. */
export function logger(): Logger {
  shared ??= createLogger({ level: process.env.LOG_LEVEL ?? "info" });
  return shared;
}

/** `MD24AG000225100013104168` -> `MD••••…4168`: country code and last four only. */
export function maskIban(iban: string): string {
  if (iban.length <= 6) return "•".repeat(iban.length);
  return iban.slice(0, 2) + "•".repeat(iban.length - 6) + iban.slice(-4);
}
