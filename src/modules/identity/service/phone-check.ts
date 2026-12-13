import { createHash, randomInt, timingSafeEqual } from "node:crypto";

import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { requestAuthSms, smsAvailable } from "@/modules/notifications";
import { type ActorContext, actingUser, authorize } from "@/platform/actor";
import type { SecretBox } from "@/platform/crypto";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { Conflict } from "@/platform/problem";

import {
  deletePhoneCheck,
  replacePhoneCheck,
  selectCodeSettings,
  selectPhoneCheck,
  setCodeChannel,
  updatePhoneCheckValue,
} from "../db/two-factor";

/**
 * Sign-in codes by SMS (Phase 5, ADR-069). A user chooses SMS on their profile
 * by typing back a code sent to the phone an admin entered for them; that
 * verifies the phone and switches their codes to SMS. Email stays the default
 * and the fallback. A changed phone number drops back to email (database
 * trigger `identity.user_phone_changed`).
 */
const SELF = "identity.self.manage";
export const PHONE_CHECK_MINUTES = 10;
export const PHONE_CHECK_TRIES = 5;
/** One SMS per minute: a double click or an impatient resend costs nothing extra. */
export const PHONE_CHECK_RESEND_SECONDS = 60;

export const phoneCheckCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[0-9]{6}$/),
});

export interface MyCodeSettings {
  /** The role requires a code at sign-in. */
  required: boolean;
  channel: "email" | "sms";
  phone: string | null;
  phoneVerified: boolean;
  /** An sms.md account is saved, so SMS can be chosen. */
  smsAvailable: boolean;
  /** A phone check code was sent and can still be typed. */
  checkPending: boolean;
  /** How long a check code can be typed. */
  checkMinutes: number;
}

const hashCode = (userId: string, code: string) =>
  createHash("sha256").update(`${userId}:${code}`).digest("hex");

/** `<sha256>:<tries>:<phone>` in identity.verification.value. */
function parseValue(value: string): { hash: string; tries: number; phone: string } | null {
  const [hash, triesText, phone] = value.split(":");
  const tries = Number(triesText);
  return hash && phone && Number.isInteger(tries) && tries >= 0 ? { hash, tries, phone } : null;
}

/**
 * The acting user's settings. Inside a transaction `lock` holds the user row,
 * so parallel requests count tries and resends one after another.
 */
async function self(db: DbExecutor, ctx: ActorContext, lock = false) {
  authorize(ctx, SELF);
  const userId = actingUser(ctx, SELF);
  const settings = await selectCodeSettings(db, userId, { lock });
  if (!settings) throw new Conflict("user_inactive");
  return { userId, settings };
}

/** Only users whose role needs a code at sign-in choose where it goes. */
function requireCodes(settings: { required: boolean }) {
  if (!settings.required) throw new Conflict("code_not_required");
}

export async function getMyCodeSettings(
  db: DbExecutor,
  ctx: ActorContext,
): Promise<MyCodeSettings> {
  authorize(ctx, SELF);
  const { userId, settings } = await self(db, ctx);
  const pending = await selectPhoneCheck(db, userId);
  return {
    required: settings.required,
    channel: settings.channel,
    phone: settings.phone,
    phoneVerified: settings.phoneVerified,
    smsAvailable: await smsAvailable(db),
    checkPending: !!pending && pending.expiresAt.getTime() > Date.now(),
    checkMinutes: PHONE_CHECK_MINUTES,
  };
}

/** Sends a code by SMS to the user's own phone, to confirm it. */
export async function sendPhoneCheck(
  db: Db,
  ctx: ActorContext,
  deps: { box: SecretBox; now?: () => Date },
): Promise<void> {
  authorize(ctx, SELF);
  const now = (deps.now ?? (() => new Date()))();
  await db.transaction(async (tx) => {
    const { userId, settings } = await self(tx, ctx, true);
    requireCodes(settings);
    if (!settings.phone) throw new Conflict("phone_missing");
    if (!(await smsAvailable(tx))) throw new Conflict("sms_unavailable");
    const previous = await selectPhoneCheck(tx, userId);
    if (
      previous &&
      now.getTime() - previous.createdAt.getTime() < PHONE_CHECK_RESEND_SECONDS * 1000
    ) {
      throw new Conflict("phone_check_wait");
    }
    // A resend keeps the wrong tries of a check still running for the same phone,
    // so resending does not buy more guesses; five wrong tries wait out the check.
    const running = previous && previous.expiresAt > now ? parseValue(previous.value) : null;
    const tries = running?.phone === settings.phone ? running.tries : 0;
    if (tries >= PHONE_CHECK_TRIES) throw new Conflict("code_locked");
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    await replacePhoneCheck(
      tx,
      userId,
      `${hashCode(userId, code)}:${tries}:${settings.phone}`,
      new Date(now.getTime() + PHONE_CHECK_MINUTES * 60_000),
    );
    await requestAuthSms(
      tx,
      ctx,
      {
        template: "identity.phone_check_code",
        recipient: settings.phone,
        locale: settings.locale,
        code,
        minutes: PHONE_CHECK_MINUTES,
      },
      deps.box,
    );
    await recordAudit(tx, ctx, {
      action: "identity.two_factor.phone_check_sent",
      entityType: "user",
      entityId: userId,
    });
  });
}

/**
 * Checks the typed code. Right: the phone is verified and codes go by SMS.
 * Wrong: the try is counted (committed before the refusal); five wrong tries
 * or a changed phone end the check.
 */
export async function confirmPhoneCheck(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof phoneCheckCodeSchema>,
  deps: { now?: () => Date } = {},
): Promise<void> {
  authorize(ctx, SELF);
  const { code } = phoneCheckCodeSchema.parse(input);
  const now = (deps.now ?? (() => new Date()))();
  const refusal = await db.transaction(async (tx) => {
    const { userId, settings } = await self(tx, ctx, true);
    requireCodes(settings);
    if (!(await smsAvailable(tx))) throw new Conflict("sms_unavailable");
    const row = await selectPhoneCheck(tx, userId);
    const pending = row ? parseValue(row.value) : null;
    if (!row || !pending || row.expiresAt <= now || pending.phone !== settings.phone) {
      if (row) await deletePhoneCheck(tx, userId);
      return "code_expired";
    }
    if (pending.tries >= PHONE_CHECK_TRIES) return "code_locked";
    const expected = Buffer.from(pending.hash, "hex");
    const given = Buffer.from(hashCode(userId, code), "hex");
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
      await updatePhoneCheckValue(
        tx,
        row.id,
        `${pending.hash}:${pending.tries + 1}:${pending.phone}`,
      );
      return pending.tries + 1 >= PHONE_CHECK_TRIES ? "code_locked" : "code_invalid";
    }
    await deletePhoneCheck(tx, userId);
    if (!(await setCodeChannel(tx, userId, { sms: pending.phone }))) return "code_expired";
    await recordAudit(tx, ctx, {
      action: "identity.two_factor.channel_set",
      entityType: "user",
      entityId: userId,
      before: { channel: settings.channel },
      after: { channel: "sms", phoneVerified: true },
    });
    return null;
  });
  if (refusal) throw new Conflict(refusal);
}

/** Back to codes by email (the phone stays verified, so SMS can be chosen again with one more code). */
export async function switchToEmailCodes(db: Db, ctx: ActorContext): Promise<void> {
  authorize(ctx, SELF);
  await db.transaction(async (tx) => {
    const { userId, settings } = await self(tx, ctx, true);
    if (settings.channel === "email") return;
    await setCodeChannel(tx, userId, "email");
    await recordAudit(tx, ctx, {
      action: "identity.two_factor.channel_set",
      entityType: "user",
      entityId: userId,
      before: { channel: "sms" },
      after: { channel: "email" },
    });
  });
}
