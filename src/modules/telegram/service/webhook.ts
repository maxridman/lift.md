import { createHash, timingSafeEqual } from "node:crypto";

import type { Db } from "@/platform/db/transaction";
import { logger } from "@/platform/logger";

import { receiveUpdate } from "./inbox";

/**
 * `POST /api/v1/telegram/webhook` (docs/API.md, ADR-063). Telegram's only
 * credential is the secret token we gave it in setWebhook, sent as
 * `X-Telegram-Bot-Api-Secret-Token`; it is compared in constant time.
 * Without a configured secret the endpoint does not exist (404). A body
 * over 256 KB (updates carry file ids, not files) or not JSON is refused; a stored, duplicate or unusable update
 * answers 200 so Telegram doesn't retry it; a database error answers 500
 * so Telegram does.
 */
export const WEBHOOK_MAX_BYTES = 256_000;

const digest = (value: string) => createHash("sha256").update(value).digest();

export function secretMatches(expected: string, given: string | null): boolean {
  return given !== null && timingSafeEqual(digest(expected), digest(given));
}

async function readCapped(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > WEBHOOK_MAX_BYTES) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > WEBHOOK_MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function handleWebhook(
  request: Request,
  deps: { db: () => Db; secret: string | undefined },
): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };
  if (!deps.secret) return new Response(null, { status: 404, headers });
  if (!secretMatches(deps.secret, request.headers.get("x-telegram-bot-api-secret-token"))) {
    return new Response(null, { status: 401, headers });
  }
  const text = await readCapped(request);
  if (text === null) return new Response(null, { status: 413, headers });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400, headers });
  }
  try {
    await receiveUpdate(deps.db(), body);
  } catch (err) {
    logger().error({ err }, "telegram webhook could not store an update");
    return new Response(null, { status: 500, headers });
  }
  return new Response(null, { status: 200, headers });
}
