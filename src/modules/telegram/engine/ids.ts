import { createHash } from "node:crypto";

/**
 * A uuid derived from its cause (RFC 9562 version 8, SHA-256 based), so the
 * same cause always gives the same row id: a repeated job inserts nothing new.
 */
export function causeId(...parts: readonly (string | number)[]): string {
  const hash = createHash("sha256").update(parts.join("\u0000")).digest();
  hash[6] = (hash[6]! & 0x0f) | 0x80;
  hash[8] = (hash[8]! & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** SHA-256 hex of a link code: only the hash is stored. */
export function hashCode(code: string): string {
  return createHash("sha256").update(code).digest("hex");
}

/** The day in UTC (yyyy-mm-dd), for "at most once a day" replies. */
export function utcDay(at: Date): string {
  return at.toISOString().slice(0, 10);
}

/** `/start CODE`, `/start@bot CODE` or a bare code from the deep link. */
export function startCode(text: string | undefined): string | null {
  const match = /^\/start(?:@[A-Za-z0-9_]{3,64})?\s+([A-Za-z0-9_-]{8,64})\s*$/.exec(text ?? "");
  return match ? match[1]! : null;
}

/** The command of a message (`/help`, `/help@bot`), lower case, or null. */
export function command(text: string | undefined): string | null {
  const match = /^\/([a-z]{1,32})(?:@[A-Za-z0-9_]{3,64})?(?:\s|$)/i.exec(text ?? "");
  return match ? match[1]!.toLowerCase() : null;
}

/** A Telegram account's display name, clipped to the column limit. */
export function tgDisplayName(user: { first_name: string; last_name?: string }): string {
  return [user.first_name, user.last_name].filter(Boolean).join(" ").slice(0, 200);
}
