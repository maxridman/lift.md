import { and, asc, desc, eq, gt, ne, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { role, session, user, userPermissionOverride } from "./schema";

/** Data access for user administration (service/users.ts). Identity's own tables only. */

// Written out in full: inside a select Drizzle renders columns unqualified,
// so `user_id = id` would compare two columns of account.
const hasPassword = sql<boolean>`EXISTS (SELECT 1 FROM identity.account a
  WHERE a.user_id = "identity"."user"."id" AND a.provider_id = 'credential')`;

const userColumns = {
  id: user.id,
  name: user.name,
  email: user.email,
  phoneNumber: user.phoneNumber,
  image: user.image,
  role: user.roleCode,
  locale: user.locale,
  deactivatedAt: user.deactivatedAt,
  createdAt: user.createdAt,
  hasPassword,
};

export type UserRow = {
  id: string;
  name: string;
  email: string;
  phoneNumber: string | null;
  image: string | null;
  role: string;
  locale: string;
  deactivatedAt: Date | null;
  createdAt: Date;
  hasPassword: boolean;
};

export async function selectStaffUsers(db: DbExecutor): Promise<UserRow[]> {
  return db
    .select(userColumns)
    .from(user)
    .where(eq(user.isServiceAccount, false))
    .orderBy(sql`${user.deactivatedAt} IS NOT NULL`, asc(user.name), asc(user.id));
}

/** One staff user, locked for update when `lock` is set. Service accounts are not staff. */
export async function selectStaffUser(
  db: DbExecutor,
  id: string,
  lock = false,
): Promise<UserRow | undefined> {
  const query = db
    .select(userColumns)
    .from(user)
    .where(and(eq(user.id, id), eq(user.isServiceAccount, false)))
    .limit(1);
  const [row] = lock ? await query.for("update") : await query;
  return row;
}

export async function updateUserFields(
  db: DbExecutor,
  id: string,
  fields: Partial<{
    name: string;
    email: string;
    phoneNumber: string | null;
    image: string | null;
    roleCode: string;
    locale: string;
    deactivatedAt: Date | null;
  }>,
): Promise<void> {
  await db.update(user).set(fields).where(eq(user.id, id));
}

/** Ends a user's sessions; `keep` spares one (the admin's own, on their own page). */
export async function deleteUserSessions(
  db: DbExecutor,
  userId: string,
  keep?: string,
): Promise<number> {
  const deleted = await db
    .delete(session)
    .where(
      keep ? and(eq(session.userId, userId), ne(session.id, keep)) : eq(session.userId, userId),
    )
    .returning({ id: session.id });
  return deleted.length;
}

export interface SessionRow {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  origin: string;
  remember: boolean;
  sessionClass: string;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
}

/** A user's sessions that have not passed their stored end, newest first. */
export async function selectUserSessions(
  db: DbExecutor,
  userId: string,
  now: Date,
): Promise<SessionRow[]> {
  return db
    .select({
      id: session.id,
      ipAddress: session.ipAddress,
      userAgent: session.userAgent,
      origin: session.origin,
      remember: session.remember,
      sessionClass: role.sessionClass,
      createdAt: session.createdAt,
      lastSeenAt: session.updatedAt,
      expiresAt: session.expiresAt,
    })
    .from(session)
    .innerJoin(user, eq(user.id, session.userId))
    .innerJoin(role, eq(role.code, user.roleCode))
    .where(and(eq(session.userId, userId), gt(session.expiresAt, now)))
    .orderBy(desc(session.updatedAt), desc(session.id))
    .limit(100);
}

/** Ends one session of the user; false when it is not theirs or already gone. */
/** Locks a session against being ended until this transaction is over; false when it is gone. */
export async function holdSessionRow(db: DbExecutor, sessionId: string): Promise<boolean> {
  const rows = await db
    .select({ id: session.id })
    .from(session)
    .where(eq(session.id, sessionId))
    .for("share");
  return rows.length > 0;
}

export async function deleteUserSession(
  db: DbExecutor,
  userId: string,
  sessionId: string,
): Promise<boolean> {
  const deleted = await db
    .delete(session)
    .where(and(eq(session.id, sessionId), eq(session.userId, userId)))
    .returning({ id: session.id });
  return deleted.length > 0;
}

export interface OverrideRow {
  permission: string;
  effect: string;
  reason: string | null;
  expiresAt: Date | null;
  createdAt: Date;
  createdByName: string | null;
}

export async function selectOverrideDetails(
  db: DbExecutor,
  userId: string,
): Promise<OverrideRow[]> {
  const rows = await db.execute<{
    permission: string;
    effect: string;
    reason: string | null;
    expires_at: Date | null;
    created_at: Date;
    created_by_name: string | null;
  }>(sql`
    SELECT o.permission_code AS permission, o.effect, o.reason, o.expires_at, o.created_at,
           u.name AS created_by_name
      FROM identity.user_permission_override o
      LEFT JOIN identity."user" u ON u.id = o.created_by
     WHERE o.user_id = ${userId}
     ORDER BY o.permission_code`);
  return rows.rows.map((r) => ({
    permission: r.permission,
    effect: r.effect,
    reason: r.reason,
    expiresAt: r.expires_at ? new Date(r.expires_at) : null,
    createdAt: new Date(r.created_at),
    createdByName: r.created_by_name,
  }));
}

export async function selectOverride(
  db: DbExecutor,
  userId: string,
  permission: string,
): Promise<{ effect: string; reason: string | null; expiresAt: Date | null } | undefined> {
  const [row] = await db
    .select({
      effect: userPermissionOverride.effect,
      reason: userPermissionOverride.reason,
      expiresAt: userPermissionOverride.expiresAt,
    })
    .from(userPermissionOverride)
    .where(
      and(
        eq(userPermissionOverride.userId, userId),
        eq(userPermissionOverride.permissionCode, permission),
      ),
    )
    .limit(1);
  return row;
}

export async function upsertOverride(
  db: DbExecutor,
  row: {
    userId: string;
    permission: string;
    effect: "grant" | "revoke";
    reason: string | null;
    expiresAt: Date | null;
    createdBy: string;
    now: Date;
  },
): Promise<void> {
  const values = {
    userId: row.userId,
    permissionCode: row.permission,
    effect: row.effect,
    reason: row.reason,
    expiresAt: row.expiresAt,
    createdBy: row.createdBy,
    createdAt: row.now,
  };
  await db
    .insert(userPermissionOverride)
    .values(values)
    .onConflictDoUpdate({
      target: [userPermissionOverride.userId, userPermissionOverride.permissionCode],
      set: {
        effect: values.effect,
        reason: values.reason,
        expiresAt: values.expiresAt,
        createdBy: values.createdBy,
        createdAt: values.createdAt,
      },
    });
}

export async function deleteOverride(
  db: DbExecutor,
  userId: string,
  permission: string,
): Promise<boolean> {
  const deleted = await db
    .delete(userPermissionOverride)
    .where(
      and(
        eq(userPermissionOverride.userId, userId),
        eq(userPermissionOverride.permissionCode, permission),
      ),
    )
    .returning({ userId: userPermissionOverride.userId });
  return deleted.length > 0;
}

/** Serializes every change that can remove the last user manager (see countUserManagers). */
export async function lockUserManagers(db: DbExecutor): Promise<void> {
  await db.execute(sql`SELECT pg_advisory_xact_lock(hashtext('identity.user_managers'))`);
}

/**
 * Active staff users who can manage users for good: they have set a
 * password (an invited user may never sign in), hold the permission by role
 * default or a grant without an expiry, and have no active revoke. An expiring grant doesn't
 * count, so the company can't end up with nobody able to manage users when
 * it runs out.
 */
export async function countUserManagers(db: DbExecutor, now: Date): Promise<number> {
  const result = await db.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM identity."user" u
     WHERE u.deactivated_at IS NULL AND NOT u.is_service_account
       AND EXISTS (SELECT 1 FROM identity.account a
                    WHERE a.user_id = u.id AND a.provider_id = 'credential')
       AND (EXISTS (SELECT 1 FROM identity.role_permission rp
                     WHERE rp.role_code = u.role_code AND rp.permission_code = 'identity.user.manage')
            OR EXISTS (SELECT 1 FROM identity.user_permission_override o
                        WHERE o.user_id = u.id AND o.permission_code = 'identity.user.manage'
                          AND o.effect = 'grant' AND o.expires_at IS NULL))
       AND NOT EXISTS (SELECT 1 FROM identity.user_permission_override o
                        WHERE o.user_id = u.id AND o.permission_code = 'identity.user.manage'
                          AND o.effect = 'revoke'
                          AND (o.expires_at IS NULL OR o.expires_at > ${now.toISOString()}))`);
  return Number(result.rows[0]?.n ?? 0);
}

/** Active Global Admins who have set a password (ADR-045): at least one must remain. */
export async function countGlobalAdmins(db: DbExecutor): Promise<number> {
  const result = await db.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM identity."user" u
     WHERE u.role_code = 'global_admin' AND u.deactivated_at IS NULL AND NOT u.is_service_account
       AND EXISTS (SELECT 1 FROM identity.account a
                    WHERE a.user_id = u.id AND a.provider_id = 'credential')`);
  return Number(result.rows[0]?.n ?? 0);
}
