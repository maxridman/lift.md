import type { BetterAuthPlugin } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import type { UserActor } from "@/platform/actor";
import { newId } from "@/platform/ids";

import { selectAuthFacts } from "../db/auth-tables";

/**
 * Opens a session for a user whose Telegram Mini App launch was verified
 * (ADR-066). Server-only: it is never on the HTTP router, so it can be
 * reached only from our route handler after the telegram module checked
 * Telegram's signature, freshness, single use and the account link. Here
 * identity decides: a deactivated user, a service account, or a user whose
 * role requires 2FA gets no session (they sign in through the browser). The
 * session is marked `origin = telegram` and lasts 24 hours (session-policy).
 */
export type TelegramSessionResult =
  | { status: "signed_in"; locale: "ro" | "ru" | "en" }
  | { status: "refused"; reason: "inactive" | "two_factor_role" };

const bodySchema = z.object({ userId: z.uuid(), tgUserId: z.number().int().positive() });

function actorFor(userId: string, role: string): UserActor {
  return { kind: "user", userId, role, permissions: new Set(), requestId: newId() };
}

export function telegramSessionPlugin(db: NodePgDatabase) {
  return {
    id: "lift-telegram-session",
    endpoints: {
      telegramSession: createAuthEndpoint.serverOnly(
        { method: "POST", body: bodySchema },
        async (ctx): Promise<TelegramSessionResult> => {
          const { userId, tgUserId } = ctx.body;
          const [facts] = await selectAuthFacts(db, userId);
          if (!facts || facts.deactivatedAt || facts.isServiceAccount) {
            if (facts) {
              await db.transaction((tx) =>
                recordAudit(tx, actorFor(userId, facts.role), {
                  action: "identity.telegram_sign_in.refused",
                  entityType: "user",
                  entityId: userId,
                  after: { reason: "inactive", tgUserId },
                }),
              );
            }
            return { status: "refused", reason: "inactive" };
          }
          // `two_factor_enabled` is the role's `requires_2fa`: a trigger keeps them equal on
          // every user insert and update (ADR-068, migration 0059), so this is the role check.
          if (facts.twoFactorEnabled) {
            await db.transaction((tx) =>
              recordAudit(tx, actorFor(userId, facts.role), {
                action: "identity.telegram_sign_in.refused",
                entityType: "user",
                entityId: userId,
                after: { reason: "two_factor_role", tgUserId },
              }),
            );
            return { status: "refused", reason: "two_factor_role" };
          }
          // Audit first: if it can't be written, no session is opened (fail closed).
          await db.transaction((tx) =>
            recordAudit(tx, actorFor(userId, facts.role), {
              action: "identity.telegram_sign_in.succeeded",
              entityType: "user",
              entityId: userId,
              after: { tgUserId },
            }),
          );
          // overrideAll: Better Auth would otherwise put the field's default back over `origin`.
          const created = await ctx.context.internalAdapter.createSession(
            userId,
            false,
            { origin: "telegram" },
            true,
          );
          if (!created) throw new Error("session was not created");
          const found = await ctx.context.internalAdapter.findUserById(userId);
          if (!found) throw new Error("user disappeared");
          await setSessionCookie(ctx, { session: created, user: found });
          const locale = facts.locale === "ru" || facts.locale === "en" ? facts.locale : "ro";
          return { status: "signed_in", locale };
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}
