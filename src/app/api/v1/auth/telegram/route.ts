import { getAuth, telegramSignIn } from "@/modules/identity";
import { checkTelegramLaunch } from "@/modules/telegram";
import { getDb } from "@/platform/db";
import { serverEnv } from "@/platform/env";

export const dynamic = "force-dynamic";

/** POST /api/v1/auth/telegram: Telegram Mini App sign-in (ADR-066, docs/API.md). */
export function POST(request: Request): Promise<Response> {
  const env = serverEnv();
  const botToken = env.TELEGRAM_BOT_TOKEN;
  return telegramSignIn(request, {
    auth: getAuth(),
    appUrl: env.APP_URL,
    ipHeader: env.CLIENT_IP_HEADER,
    checkLaunch: botToken
      ? (initData) => checkTelegramLaunch(getDb(), { initData, botToken, now: new Date() })
      : undefined,
  });
}
