import { randomBytes, randomInt } from "node:crypto";

import { requestAuthEmail, requestAuthSms, smsAvailable } from "@/modules/notifications";
import type { ActorContext } from "@/platform/actor";
import type { SecretBox } from "@/platform/crypto";
import type { Db } from "@/platform/db/transaction";

import { type Auth, passwordLink, RESET_LINK_HOURS, smsLinkId } from "./config";

/** How long a new user's set-password link works (docs/SECURITY.md section 1). */
export const SET_PASSWORD_LINK_HOURS = 24;

/**
 * The SMS link's token: 10 letters and digits (about 59 bits), so the SMS fits
 * one segment (Max 2026-12-29, ADR-069). Stored hashed like the emailed token;
 * guessing is held back by the link's life and the reset endpoint's rate limit.
 */
export const SMS_TOKEN_LENGTH = 10;
/**
 * What the reset-password page accepts as a token: Better Auth's emailed
 * token (longer) or the SMS one (SMS_TOKEN_LENGTH). The server checks it.
 */
export const PASSWORD_LINK_TOKEN = new RegExp(`^[A-Za-z0-9_-]{${SMS_TOKEN_LENGTH},128}$`);
const SMS_TOKEN_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

export function smsToken(): string {
  let token = "";
  for (let i = 0; i < SMS_TOKEN_LENGTH; i += 1) {
    token += SMS_TOKEN_ALPHABET[randomInt(SMS_TOKEN_ALPHABET.length)];
  }
  return token;
}

interface LinkTarget {
  userId: string;
  email: string;
  locale: "ro" | "ru" | "en";
  /** E.164. When set and the sms.md account is saved, the link also goes by SMS. */
  phone?: string | null;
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
  const expiresAt = new Date(now.getTime() + email.hours * 3_600_000);
  const context = await auth.$context;
  await context.internalAdapter.createVerificationValue({
    identifier: `reset-password:${token}`,
    value: target.userId,
    expiresAt,
  });
  const phone = target.phone && (await smsAvailable(db)) ? target.phone : null;
  // Beside the email, never instead of it (Max 2026-12-29): a mistyped number
  // must not leave the person without a link. Whichever link is used first
  // sets the password, and the other links end with it (config.ts).
  const smsLink = phone ? smsToken() : null;
  if (phone && smsLink) {
    await context.internalAdapter.createVerificationValue({
      identifier: `reset-password:${smsLink}`,
      value: target.userId,
      expiresAt,
    });
    await context.internalAdapter.createVerificationValue({
      identifier: smsLinkId(smsLink, phone),
      value: target.userId,
      expiresAt,
    });
  }
  return db.transaction(async (tx) => {
    const id = await requestAuthEmail(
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
    );
    if (phone && smsLink) {
      await requestAuthSms(
        tx,
        ctx,
        {
          template: email.template,
          recipient: phone,
          locale: target.locale,
          link: passwordLink(deps.appUrl, target.locale, smsLink),
          hours: email.hours,
        },
        deps.box,
      );
    }
    return id;
  });
}
