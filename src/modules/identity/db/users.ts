import { and, eq, isNull, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { account, user } from "./schema";

export async function insertUser(
  tx: DbExecutor,
  row: { id: string; name: string; email: string; roleCode: string; locale: string },
): Promise<void> {
  await tx.insert(user).values(row);
}

export async function countActiveAdmins(tx: DbExecutor): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(user)
    .where(and(eq(user.roleCode, "admin"), isNull(user.deactivatedAt)));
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
        eq(user.roleCode, "admin"),
        isNull(user.deactivatedAt),
        sql`lower(${user.email}) = lower(${email})`,
        sql`NOT EXISTS (SELECT 1 FROM ${account} WHERE ${account.userId} = ${user.id} AND ${account.providerId} = 'credential')`,
      ),
    );
  return row;
}
