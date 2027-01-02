import { eq, sql } from "drizzle-orm";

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

/**
 * Removes every verification row that names the user as its value: trusted
 * devices, a sign-in waiting for its code, and unused password links.
 * Identifiers are stored hashed, so the value is the only handle we have.
 */
export async function deleteUserVerifications(db: DbExecutor, userId: string): Promise<number> {
  const deleted = await db
    .delete(verification)
    .where(eq(verification.value, userId))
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

/** The user's own sign-in code settings: whether codes are needed, and the phone in the CRM. */
export async function selectCodeSettings(db: DbExecutor, userId: string) {
  const { rows } = await db.execute<{ required: boolean; phone: string | null }>(
    sql`SELECT two_factor_enabled AS required, phone_number AS phone
          FROM identity."user" WHERE id = ${userId} AND deactivated_at IS NULL`,
  );
  return rows[0];
}

/**
 * Marks the phone confirmed (a link sent there by SMS was used), only while
 * the user still has that number. Returns false when nothing changed.
 */
export async function confirmPhone(
  db: DbExecutor,
  userId: string,
  phone: string,
): Promise<boolean> {
  const { rows } = await db.execute<{ id: string }>(
    sql`UPDATE identity."user" SET phone_number_verified = true, updated_at = now()
         WHERE id = ${userId} AND phone_number = ${phone} RETURNING id`,
  );
  return rows.length > 0;
}
