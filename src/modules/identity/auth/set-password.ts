import { randomBytes } from "node:crypto";

import { requestAuthEmail } from "@/modules/notifications";
import type { ActorContext } from "@/platform/actor";
import type { SecretBox } from "@/platform/crypto";
import type { Db } from "@/platform/db/transaction";

import { type Auth, passwordLink, RESET_LINK_HOURS } from "./config";

/** How long a new user's set-password link works (docs/SECURITY.md section 1). */
export const SET_PASSWORD_LINK_HOURS = 24;

interface LinkTarget {
  userId: string;
  email: string;
  locale: "ro" | "ru" | "en";
}
interface IssueDeps {
  box: SecretBox;
  appUrl: string;
  now?: Date;
}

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
  target: LinkTarget,
  deps: IssueDeps,
): Promise<string> {
  return issueLink(auth, db, ctx, target, deps, {
    template: "identity.set_password",
    hours: SET_PASSWORD_LINK_HOURS,
  });
}

/**
 * The same emailed reset link as "Forgot password?", sent by an admin for a
 * user who has a password. The old password works until a new one is set.
 */
export async function issueResetPasswordLink(
  auth: Auth,
  db: Db,
  ctx: ActorContext,
  target: LinkTarget,
  deps: IssueDeps,
): Promise<string> {
  return issueLink(auth, db, ctx, target, deps, {
    template: "identity.reset_password",
    hours: RESET_LINK_HOURS,
  });
}

async function issueLink(
  auth: Auth,
  db: Db,
  ctx: ActorContext | null,
  target: LinkTarget,
  deps: IssueDeps,
  email: { template: "identity.set_password" | "identity.reset_password"; hours: number },
): Promise<string> {
  const token = randomBytes(24).toString("base64url");
  const now = deps.now ?? new Date();
  const context = await auth.$context;
  await context.internalAdapter.createVerificationValue({
    identifier: `reset-password:${token}`,
    value: target.userId,
    expiresAt: new Date(now.getTime() + email.hours * 3_600_000),
  });
  return db.transaction((tx) =>
    requestAuthEmail(
      tx,
      ctx,
      {
        template: email.template,
        recipient: target.email,
        locale: target.locale,
        link: passwordLink(deps.appUrl, target.locale, token),
        hours: email.hours,
      },
      deps.box,
    ),
  );
}
