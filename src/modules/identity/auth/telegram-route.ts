import { z } from "zod";

import { clientIp, type ClientIpHeader } from "@/platform/http";
import { anonymousLimiter } from "@/platform/http/rate-limit";
import { newId } from "@/platform/ids";
import { logger } from "@/platform/logger";

import type { Auth } from "./config";

/**
 * `POST /api/v1/auth/telegram` (docs/API.md, ADR-066): the Telegram Mini App
 * page posts the launch data Telegram gave it; a verified launch of a linked
 * user who may sign in this way gets the session cookie and the page to open.
 * The launch itself is checked by the telegram module (passed in by the
 * route, so identity does not import it); identity opens the session.
 * Answers problem+json with stable codes; nothing is cached.
 */
export type TelegramLaunchOutcome =
  | { kind: "linked"; userId: string; tgUserId: number; liftCode: string | null }
  | { kind: "invalid" | "stale" | "replayed" | "unlinked" };

export interface TelegramSignInDeps {
  auth: Auth;
  appUrl: string | undefined;
  ipHeader: ClientIpHeader | undefined;
  /** Undefined when TELEGRAM_BOT_TOKEN is not set: the endpoint does not exist. */
  checkLaunch: ((initData: string) => Promise<TelegramLaunchOutcome>) | undefined;
}

const bodySchema = z.object({ initData: z.string().min(1).max(8192) });
const MAX_BODY = 16_384;

const CODES = {
  invalid: { status: 401, code: "telegram_launch_invalid" },
  stale: { status: 401, code: "telegram_launch_stale" },
  replayed: { status: 409, code: "telegram_launch_used" },
  unlinked: { status: 403, code: "telegram_not_linked" },
  inactive: { status: 403, code: "telegram_sign_in_refused" },
  two_factor_role: { status: 403, code: "telegram_use_browser" },
} as const;

function problem(status: number, code: string, requestId: string, extra?: Headers): Response {
  const headers = new Headers(extra);
  headers.set("Content-Type", "application/problem+json");
  headers.set("Cache-Control", "no-store");
  const body = {
    type: `https://ops.lift.md/problems/${code.replaceAll("_", "-")}`,
    title: code,
    status,
    code,
    requestId,
    instance: "/api/v1/auth/telegram",
  };
  return new Response(JSON.stringify(body), { status, headers });
}

export async function telegramSignIn(
  request: Request,
  deps: TelegramSignInDeps,
): Promise<Response> {
  const requestId = newId();
  const log = logger().child({ requestId, route: "auth.telegram" });
  if (!deps.checkLaunch) return problem(404, "not_found", requestId);

  const ip = clientIp(request.headers, deps.ipHeader ?? "x-forwarded-for") ?? "unknown";
  const wait = anonymousLimiter.take(`tg-sign-in:${ip}`);
  if (wait > 0) {
    return problem(429, "rate_limited", requestId, new Headers({ "Retry-After": String(wait) }));
  }
  // Only the app's own Mini App page may post here (a cross-site page can't plant a session).
  const expected = new URL(deps.appUrl ?? request.url).origin;
  if (request.headers.get("origin") !== expected) return problem(403, "forbidden", requestId);
  if (Number(request.headers.get("content-length") ?? "0") > MAX_BODY) {
    return problem(413, "payload_too_large", requestId);
  }
  // A chunked body has no length header: measure what arrived before parsing it.
  const raw = await request.text();
  if (raw.length > MAX_BODY) return problem(413, "payload_too_large", requestId);

  let parsed: z.infer<typeof bodySchema>;
  try {
    parsed = bodySchema.parse(JSON.parse(raw));
  } catch {
    return problem(422, "validation", requestId);
  }

  const launch = await deps.checkLaunch(parsed.initData);
  if (launch.kind !== "linked") {
    log.warn({ outcome: launch.kind }, "telegram sign-in refused");
    const { status, code } = CODES[launch.kind];
    return problem(status, code, requestId);
  }

  const { headers, response } = await deps.auth.api.telegramSession({
    body: { userId: launch.userId, tgUserId: launch.tgUserId },
    headers: request.headers,
    returnHeaders: true,
  });
  if (response.status === "refused") {
    log.warn({ outcome: response.reason }, "telegram sign-in refused");
    const { status, code } = CODES[response.reason];
    return problem(status, code, requestId);
  }
  const query = launch.liftCode ? `?lift=${encodeURIComponent(launch.liftCode)}` : "";
  const out = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
  for (const cookie of headers.getSetCookie()) out.append("Set-Cookie", cookie);
  return new Response(JSON.stringify({ redirect: `/${response.locale}/m${query}` }), {
    status: 200,
    headers: out,
  });
}
