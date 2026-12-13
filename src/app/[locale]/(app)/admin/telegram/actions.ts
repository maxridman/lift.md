"use server";

import { runAction } from "@/modules/identity";
import {
  approveTelegramGroup,
  blockTelegramGroup,
  chatDecisionSchema,
  chatIdSchema,
  createLinkCode,
  noInputSchema,
  unlinkMyTelegram,
  unlinkTelegramUser,
  userIdSchema,
} from "@/modules/telegram";
import { getDb } from "@/platform/db";
import { serverEnv } from "@/platform/env";

const ADMIN = { revalidate: ["/[locale]/admin/telegram"] } as const;
const PROFILE = { revalidate: ["/[locale]/profile"] } as const;

export async function approveTelegramGroupAction(raw: unknown) {
  return runAction(raw, chatDecisionSchema, (ctx, i) => approveTelegramGroup(getDb(), ctx, i), {
    ...ADMIN,
    name: "telegram.approveTelegramGroup",
  });
}

export async function blockTelegramGroupAction(raw: unknown) {
  return runAction(raw, chatIdSchema, (ctx, i) => blockTelegramGroup(getDb(), ctx, i), {
    ...ADMIN,
    name: "telegram.blockTelegramGroup",
  });
}

export async function unlinkTelegramUserAction(raw: unknown) {
  return runAction(raw, userIdSchema, (ctx, i) => unlinkTelegramUser(getDb(), ctx, i), {
    ...ADMIN,
    name: "telegram.unlinkTelegramUser",
  });
}

export async function createLinkCodeAction(raw: unknown) {
  return runAction(
    raw,
    noInputSchema,
    (ctx) => createLinkCode(getDb(), ctx, { botUsername: serverEnv().TELEGRAM_BOT_USERNAME }),
    { ...PROFILE, name: "telegram.createLinkCode" },
  );
}

export async function unlinkMyTelegramAction(raw: unknown) {
  return runAction(raw, noInputSchema, (ctx) => unlinkMyTelegram(getDb(), ctx), {
    ...PROFILE,
    name: "telegram.unlinkMyTelegram",
  });
}
