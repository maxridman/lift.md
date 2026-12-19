import { createHmac, timingSafeEqual } from "node:crypto";

import { liftCodeIn } from "@/modules/register";

/**
 * Telegram Mini App launch data (`initData`, ADR-066). Telegram signs the
 * query string it hands the Mini App: the data-check string is every field
 * except `hash`, as `key=value`, sorted and joined by newlines; the key is
 * HMAC-SHA256 of the bot token with the key "WebAppData"; `hash` is the hex
 * HMAC-SHA256 of the data-check string with that key
 * (core.telegram.org/bots/webapps, "Validating data received via the Mini
 * App"). Pure: callers pass the token and the clock.
 */

/** Launch data older than this is refused (a bearer credential should be short-lived). */
export const INIT_DATA_MAX_AGE_SECONDS = 300;
/** Clock skew allowed for an `auth_date` slightly in the future. */
const FUTURE_SKEW_SECONDS = 60;
const MAX_RAW = 8192;
const START_PARAM = /^[A-Za-z0-9_-]{1,512}$/;

export type InitDataCheck =
  | {
      ok: true;
      tgUserId: number;
      username: string | null;
      name: string;
      languageCode: string | null;
      startParam: string | null;
      /** The launch's own hash: the key for refusing a second use. */
      hash: string;
      authDate: Date;
    }
  | { ok: false; reason: "malformed" | "bad_hash" | "stale" };

export function checkInitData(
  raw: string,
  options: { botToken: string; now: Date; maxAgeSeconds?: number },
): InitDataCheck {
  if (options.botToken.length === 0) throw new Error("bot token is required");
  if (raw.length === 0 || raw.length > MAX_RAW) return { ok: false, reason: "malformed" };

  const params = new URLSearchParams(raw);
  const seen = new Set<string>();
  const pairs: string[] = [];
  let hash: string | undefined;
  for (const [key, value] of params) {
    if (seen.has(key)) return { ok: false, reason: "malformed" };
    seen.add(key);
    if (key === "hash") hash = value;
    else pairs.push(`${key}=${value}`);
  }
  if (!hash || !/^[0-9a-f]{64}$/.test(hash)) return { ok: false, reason: "malformed" };

  const secret = createHmac("sha256", "WebAppData").update(options.botToken).digest();
  const expected = createHmac("sha256", secret).update(pairs.sort().join("\n")).digest();
  if (!timingSafeEqual(expected, Buffer.from(hash, "hex"))) {
    return { ok: false, reason: "bad_hash" };
  }

  const authSeconds = Number(params.get("auth_date"));
  if (!Number.isSafeInteger(authSeconds) || authSeconds <= 0) {
    return { ok: false, reason: "malformed" };
  }
  const nowSeconds = Math.floor(options.now.getTime() / 1000);
  const age = nowSeconds - authSeconds;
  if (age > (options.maxAgeSeconds ?? INIT_DATA_MAX_AGE_SECONDS) || age < -FUTURE_SKEW_SECONDS) {
    return { ok: false, reason: "stale" };
  }

  const user = parseUser(params.get("user"));
  if (!user) return { ok: false, reason: "malformed" };
  const startParam = params.get("start_param");
  if (startParam !== null && !START_PARAM.test(startParam)) {
    return { ok: false, reason: "malformed" };
  }
  return {
    ok: true,
    ...user,
    startParam,
    hash,
    authDate: new Date(authSeconds * 1000),
  };
}

function parseUser(json: string | null) {
  if (!json) return null;
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const u = value as Record<string, unknown>;
  if (typeof u.id !== "number" || !Number.isSafeInteger(u.id) || u.id <= 0) return null;
  if (typeof u.first_name !== "string" || u.first_name.length === 0) return null;
  const text = (v: unknown, max: number) =>
    typeof v === "string" && v.length > 0 ? v.slice(0, max) : null;
  const last = text(u.last_name, 100);
  return {
    tgUserId: u.id,
    username: text(u.username, 64),
    name: [u.first_name.slice(0, 100), last].filter(Boolean).join(" "),
    languageCode: text(u.language_code, 16),
  };
}

/** `lift_BO1234P2` (a bot link to one lift) gives `BO 1234 P 2`; anything else gives null. */
export function liftCodeFromStartParam(startParam: string | null): string | null {
  const match = /^lift_([A-Z]{2}[0-9]{4,6}[A-Z][0-9]{1,3})$/.exec(startParam ?? "");
  return match ? liftCodeIn(match[1]!) : null;
}
