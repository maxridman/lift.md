import { eq, or, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";

import { twoFactor, verification } from "./schema";

/**
 * Data access for 2FA by email code (ADR-068). The two_factor row carries no
 * secret while only email codes are used; it exists so Better Auth's account
 * lockout (failed codes across all codes of a user) has somewhere to count.
 */
export async function ensureTwoFactorRow(db: DbExecutor, userId: string): Promise<void> {
  await db
    .insert(twoFactor)
    .values({ id: newId(), userId, secret: "", backupCodes: "" })
    .onConflictDoNothing({ target: twoFactor.userId });
}

const phoneCheckId = (userId: string) => `phone-check:${userId}`;

/**
 * Removes every verification row that names the user as its value: trusted
 * devices, a sign-in waiting for its code, and unused password links; also
 * their pending phone check (ADR-069).
 * Identifiers are stored hashed, so the value is the only handle we have.
 */
export async function deleteUserVerifications(db: DbExecutor, userId: string): Promise<number> {
  const deleted = await db
    .delete(verification)
    .where(or(eq(verification.value, userId), eq(verification.identifier, phoneCheckId(userId))))
    .returning({ id: verification.id });
  return deleted.length;
}

/** Clears a lockout, so a user an admin has helped can try again at once. */
export async function clearTwoFactorLock(db: DbExecutor, userId: string): Promise<void> {
  await db
    .update(twoFactor)
    .set({ failedVerificationCount: 0, lockedUntil: sql`NULL` })
    .where(eq(twoFactor.userId, userId));
}

/** A pending phone check (ADR-069): a hashed code, the tries so far and the phone it was sent to. */
export interface PhoneCheckRow {
  id: string;
  value: string;
  expiresAt: Date;
  createdAt: Date;
}

export async function selectPhoneCheck(
  db: DbExecutor,
  userId: string,
): Promise<PhoneCheckRow | undefined> {
  const [row] = await db
    .select({
      id: verification.id,
      value: verification.value,
      expiresAt: verification.expiresAt,
      createdAt: verification.createdAt,
    })
    .from(verification)
    .where(eq(verification.identifier, phoneCheckId(userId)))
    .orderBy(sql`${verification.createdAt} DESC`)
    .limit(1);
  return row;
}

export async function replacePhoneCheck(
  db: DbExecutor,
  userId: string,
  value: string,
  expiresAt: Date,
): Promise<void> {
  await db.delete(verification).where(eq(verification.identifier, phoneCheckId(userId)));
  await db
    .insert(verification)
    .values({ id: newId(), identifier: phoneCheckId(userId), value, expiresAt });
}

export async function updatePhoneCheckValue(
  db: DbExecutor,
  id: string,
  value: string,
): Promise<void> {
  await db.update(verification).set({ value }).where(eq(verification.id, id));
}

export async function deletePhoneCheck(db: DbExecutor, userId: string): Promise<void> {
  await db.delete(verification).where(eq(verification.identifier, phoneCheckId(userId)));
}

/** The user's own sign-in code settings. */
export async function selectCodeSettings(
  db: DbExecutor,
  userId: string,
  opts: { lock?: boolean } = {},
) {
  const { rows } = await db.execute<{
    required: boolean;
    channel: "email" | "sms";
    phone: string | null;
    phoneVerified: boolean;
    locale: "ro" | "ru" | "en";
  }>(sql`SELECT two_factor_enabled AS required, two_factor_channel AS channel,
                phone_number AS phone, phone_number_verified AS "phoneVerified", locale
           FROM identity."user" WHERE id = ${userId} AND deactivated_at IS NULL
           ${opts.lock ? sql`FOR UPDATE` : sql``}`);
  return rows[0];
}

/**
 * Sets where codes go. `{ sms: phone }` also marks the phone verified (the
 * user just typed its code), only while the number is still that phone.
 * Returns false when nothing changed.
 */
export async function setCodeChannel(
  db: DbExecutor,
  userId: string,
  channel: "email" | { sms: string },
): Promise<boolean> {
  const { rows } = await db.execute<{ id: string }>(
    channel === "email"
      ? sql`UPDATE identity."user" SET two_factor_channel = 'email', updated_at = now() WHERE id = ${userId} RETURNING id`
      : sql`UPDATE identity."user" SET phone_number_verified = true, two_factor_channel = 'sms', updated_at = now()
             WHERE id = ${userId} AND phone_number = ${channel.sms} RETURNING id`,
  );
  return rows.length > 0;
}
