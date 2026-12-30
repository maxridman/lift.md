import { and, eq, gt, isNull } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { role, rolePermission, session, user, userPermissionOverride } from "./schema";

export interface ActiveUserRow {
  id: string;
  name: string;
  email: string;
  roleCode: string;
  sessionClass: string;
  locale: string;
  sessionId: string;
  sessionOrigin: string;
  sessionRemember: boolean;
  expiresAt: Date;
  lastSeenAt: Date;
}

/** The user behind a live session: the session has not expired and the user is not deactivated. */
export async function selectActiveSessionUser(
  db: DbExecutor,
  by: { token: string } | { sessionId: string },
  now: Date,
): Promise<ActiveUserRow | undefined> {
  const [row] = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      roleCode: user.roleCode,
      sessionClass: role.sessionClass,
      locale: user.locale,
      sessionId: session.id,
      sessionOrigin: session.origin,
      sessionRemember: session.remember,
      expiresAt: session.expiresAt,
      lastSeenAt: session.updatedAt,
    })
    .from(session)
    .innerJoin(user, eq(user.id, session.userId))
    .innerJoin(role, eq(role.code, user.roleCode))
    .where(
      and(
        "token" in by ? eq(session.token, by.token) : eq(session.id, by.sessionId),
        gt(session.expiresAt, now),
        isNull(user.deactivatedAt),
        eq(user.isServiceAccount, false),
      ),
    )
    .limit(1);
  return row;
}

/** An active (not deactivated) staff user, for work the worker does on their behalf. */
export async function selectActiveUser(
  db: DbExecutor,
  userId: string,
): Promise<{ id: string; roleCode: string } | undefined> {
  const [row] = await db
    .select({ id: user.id, roleCode: user.roleCode })
    .from(user)
    .where(and(eq(user.id, userId), isNull(user.deactivatedAt), eq(user.isServiceAccount, false)))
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

/** Slides a session: the request counts as activity and the expiry moves forward. */
export async function touchSession(
  db: DbExecutor,
  sessionId: string,
  now: Date,
  expiresAt: Date,
): Promise<void> {
  await db.update(session).set({ updatedAt: now, expiresAt }).where(eq(session.id, sessionId));
}

export async function deleteSession(db: DbExecutor, sessionId: string): Promise<void> {
  await db.delete(session).where(eq(session.id, sessionId));
}
