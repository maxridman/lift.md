import { randomBytes } from "node:crypto";

import { requestAuthEmail } from "@/modules/notifications";
import type { ActorContext } from "@/platform/actor";
import type { SecretBox } from "@/platform/crypto";
import type { Db } from "@/platform/db/transaction";

import { type Auth, passwordLink } from "./config";

/** How long a new user's set-password link works (docs/SECURITY.md section 1). */
export const SET_PASSWORD_LINK_HOURS = 24;

/**
 * Issues a set-password link for a user who has none yet (an invite, or the
 * first admin from the CLI) and queues the email. The token is Better Auth's
 * own reset token (stored hashed), so the reset page and endpoint complete
 * it and create the credential. Callers authorize and audit the business
 * action (creating the user); this only mints the link.
 */
export async function issueSetPasswordLink(
  auth: Auth,
  db: Db,
  ctx: ActorContext | null,
  target: { userId: string; email: string; locale: "ro" | "ru" | "en" },
  deps: { box: SecretBox; appUrl: string; now?: Date },
): Promise<string> {
  const token = randomBytes(24).toString("base64url");
  const now = deps.now ?? new Date();
  const context = await auth.$context;
  await context.internalAdapter.createVerificationValue({
    identifier: `reset-password:${token}`,
    value: target.userId,
    expiresAt: new Date(now.getTime() + SET_PASSWORD_LINK_HOURS * 3_600_000),
  });
  return db.transaction((tx) =>
    requestAuthEmail(
      tx,
      ctx,
      {
        template: "identity.set_password",
        recipient: target.email,
        locale: target.locale,
        link: passwordLink(deps.appUrl, target.locale, token),
        hours: SET_PASSWORD_LINK_HOURS,
      },
      deps.box,
    ),
  );
}
