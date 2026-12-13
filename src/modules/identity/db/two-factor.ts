import { eq, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";

import { twoFactor, verification } from "./schema";

/**
 * Data access for 2FA by email code (ADR-067). The two_factor row carries no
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
