import type { Db } from "@/platform/db/transaction";

import { claimLaunch } from "../db/launches";
import { selectLiveLinkByTg } from "../db/links";
import { checkInitData, liftCodeFromStartParam } from "../engine/init-data";

/**
 * A Telegram Mini App launch, checked for sign-in (ADR-066, docs/SECURITY.md
 * section 1). Like the webhook, it runs before there is any actor: the
 * credential is Telegram's signature over the launch data, made with our bot
 * token. A launch is accepted once, within 5 minutes, and only for a live
 * account link (M5); identity then decides whether that user may get a session.
 */
export type TelegramLaunch =
  | { kind: "linked"; userId: string; tgUserId: number; liftCode: string | null }
  | { kind: "invalid" | "stale" | "replayed" | "unlinked" };

const FORGET_AFTER_MS = 3_600_000;

export async function checkTelegramLaunch(
  db: Db,
  input: { initData: string; botToken: string; now: Date },
): Promise<TelegramLaunch> {
  const check = checkInitData(input.initData, { botToken: input.botToken, now: input.now });
  if (!check.ok) return { kind: check.reason === "stale" ? "stale" : "invalid" };
  return db.transaction(async (tx) => {
    const first = await claimLaunch(tx, {
      hash: check.hash,
      tgUserId: check.tgUserId,
      at: input.now,
      forgetBefore: new Date(input.now.getTime() - FORGET_AFTER_MS),
    });
    if (!first) return { kind: "replayed" } as const;
    const link = await selectLiveLinkByTg(tx, check.tgUserId);
    if (!link) return { kind: "unlinked" } as const;
    return {
      kind: "linked",
      userId: link.userId,
      tgUserId: check.tgUserId,
      liftCode: liftCodeFromStartParam(check.startParam),
    } as const;
  });
}
