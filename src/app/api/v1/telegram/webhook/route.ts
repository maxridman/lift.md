import { handleWebhook } from "@/modules/telegram";
import { getDb } from "@/platform/db";
import { serverEnv } from "@/platform/env";

export const dynamic = "force-dynamic";

/** POST /api/v1/telegram/webhook: Telegram's updates (secret header; docs/API.md). */
export function POST(request: Request): Promise<Response> {
  return handleWebhook(request, { db: getDb, secret: serverEnv().TELEGRAM_WEBHOOK_SECRET });
}
