import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { account, user } from "./schema";

export async function insertUser(
  tx: DbExecutor,
  row: { id: string; name: string; email: string; roleCode: string; locale: string },
): Promise<void> {
  await tx.insert(user).values(row);
}

/** Roles that count as an administrator for the first-admin bootstrap. */
const ADMIN_ROLES = ["admin", "global_admin"];

export async function countActiveAdmins(tx: DbExecutor): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(user)
    .where(and(inArray(user.roleCode, ADMIN_ROLES), isNull(user.deactivatedAt)));
  return row?.n ?? 0;
}

/** An active admin with this email who never set a password (the set-password link was lost). */
export async function findAdminWithoutPassword(
  tx: DbExecutor,
  email: string,
): Promise<{ id: string; locale: string } | undefined> {
  const [row] = await tx
    .select({ id: user.id, locale: user.locale })
    .from(user)
    .where(
      and(
        inArray(user.roleCode, ADMIN_ROLES),
        isNull(user.deactivatedAt),
        sql`lower(${user.email}) = lower(${email})`,
        sql`NOT EXISTS (SELECT 1 FROM ${account} WHERE ${account.userId} = ${user.id} AND ${account.providerId} = 'credential')`,
      ),
    );
  return row;
}

/** Display names for a set of user ids (audit history, "by"). */
export async function selectUserNames(
  db: DbExecutor,
  ids: readonly string[],
): Promise<{ id: string; name: string }[]> {
  if (ids.length === 0) return [];
  return db
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(inArray(user.id, [...ids]));
}

/** A user's sign-in email, lowercased; null for an unknown or deactivated user. */
export async function selectUserCreatedAt(db: DbExecutor, id: string): Promise<Date | null> {
  const [row] = await db.select({ at: user.createdAt }).from(user).where(eq(user.id, id));
  return row?.at ?? null;
}

export async function selectActiveUserEmail(db: DbExecutor, id: string): Promise<string | null> {
  const [row] = await db
    .select({ email: sql<string>`lower(${user.email})` })
    .from(user)
    .where(and(eq(user.id, id), isNull(user.deactivatedAt)));
  return row?.email ?? null;
}

/** Name, lowercased sign-in email and phone of active users (mail signatures, ADR-065). */
export async function selectActiveContacts(
  db: DbExecutor,
  ids: readonly string[],
): Promise<{ id: string; name: string; email: string; phone: string | null }[]> {
  if (ids.length === 0) return [];
  return db
    .select({
      id: user.id,
      name: user.name,
      email: sql<string>`lower(${user.email})`,
      phone: user.phoneNumber,
    })
    .from(user)
    .where(and(inArray(user.id, [...ids]), isNull(user.deactivatedAt)))
    .orderBy(user.name, user.id);
}
