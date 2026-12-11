import { and, eq, gt, isNull } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { rolePermission, session, user, userPermissionOverride } from "./schema";

export interface ActiveUserRow {
  id: string;
  roleCode: string;
  locale: string;
}

/** The user behind a live session: the session has not expired and the user is not deactivated. */
export async function selectActiveSessionUser(
  db: DbExecutor,
  token: string,
  now: Date,
): Promise<ActiveUserRow | undefined> {
  const [row] = await db
    .select({ id: user.id, roleCode: user.roleCode, locale: user.locale })
    .from(session)
    .innerJoin(user, eq(user.id, session.userId))
    .where(
      and(
        eq(session.token, token),
        gt(session.expiresAt, now),
        isNull(user.deactivatedAt),
        eq(user.isServiceAccount, false),
      ),
    )
    .limit(1);
  return row;
}

export async function selectRolePermissions(db: DbExecutor, roleCode: string): Promise<string[]> {
  const rows = await db
    .select({ code: rolePermission.permissionCode })
    .from(rolePermission)
    .where(eq(rolePermission.roleCode, roleCode));
  return rows.map((row) => row.code);
}

export async function selectOverrides(db: DbExecutor, userId: string) {
  return db
    .select({
      permission: userPermissionOverride.permissionCode,
      effect: userPermissionOverride.effect,
      expiresAt: userPermissionOverride.expiresAt,
    })
    .from(userPermissionOverride)
    .where(eq(userPermissionOverride.userId, userId));
}
