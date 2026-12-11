/*
 * Zod issues to translatable message keys. Schemas stay locale-free: either
 * a schema sets `{ error: "errors.<key>" }` itself, or the built-in issue code
 * maps here. Messages live under `errors.*` in messages/<locale>.json.
 */
export interface MessageRef {
  key: string;
  values?: Record<string, string | number>;
}

interface IssueLike {
  code?: string;
  origin?: string;
  minimum?: number | bigint;
  maximum?: number | bigint;
  format?: string;
  input?: unknown;
}

const num = (v: number | bigint | undefined) => (typeof v === "bigint" ? Number(v) : (v ?? 0));

export function issueToMessage(issue: IssueLike): MessageRef {
  switch (issue.code) {
    case "invalid_type":
      return issue.input === undefined || issue.input === null || issue.input === ""
        ? { key: "errors.required" }
        : { key: "errors.invalid" };
    case "too_small":
      if (issue.origin === "string") {
        return num(issue.minimum) <= 1
          ? { key: "errors.required" }
          : { key: "errors.tooShort", values: { min: num(issue.minimum) } };
      }
      if (issue.origin === "array" || issue.origin === "set")
        return { key: "errors.selectAtLeast", values: { min: num(issue.minimum) } };
      return { key: "errors.tooSmall", values: { min: num(issue.minimum) } };
    case "too_big":
      if (issue.origin === "string")
        return { key: "errors.tooLong", values: { max: num(issue.maximum) } };
      return { key: "errors.tooBig", values: { max: num(issue.maximum) } };
    case "invalid_format":
      return issue.format === "email" ? { key: "errors.email" } : { key: "errors.invalid" };
    default:
      return { key: "errors.invalid" };
  }
}

const PREFIX = "i18n:";

/** Encodes a message ref into the string Zod and react-hook-form carry around. */
export function encodeMessage(ref: MessageRef): string {
  return PREFIX + JSON.stringify(ref);
}

/** Accepts an encoded ref, a bare `errors.*` key, or plain text (shown as is). */
export function decodeMessage(message: string | undefined): MessageRef | { text: string } | null {
  if (!message) return null;
  if (message.startsWith(PREFIX)) {
    try {
      const parsed = JSON.parse(message.slice(PREFIX.length)) as MessageRef;
      if (typeof parsed.key === "string") return parsed;
    } catch {
      /* fall through */
    }
  }
  if (/^errors\.[A-Za-z0-9_.]+$/.test(message)) return { key: message };
  return { text: message };
}

/** Pass to zodResolver / safeParse as `{ error: zodErrorMap }`, or install globally with z.config. */
export function zodErrorMap(issue: IssueLike & { message?: string }): string {
  return encodeMessage(issueToMessage(issue));
}
