import { and, eq, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { role, rolePermission, user } from "./schema";

/** identity.role and identity.role_permission, for the role admin (ADR-045). */
export type RoleRow = {
  code: string;
  isBuiltin: boolean;
  sessionClass: string;
  nameRo: string | null;
  nameRu: string | null;
  nameEn: string | null;
  permissions: string[];
  userCount: number;
};

export async function selectRoles(db: DbExecutor, code?: string): Promise<RoleRow[]> {
  const { rows } = await db.execute<RoleRow>(sql`
    SELECT r.code, r.is_builtin AS "isBuiltin", r.session_class AS "sessionClass",
           r.name_ro AS "nameRo", r.name_ru AS "nameRu", r.name_en AS "nameEn",
           COALESCE((SELECT array_agg(rp.permission_code ORDER BY rp.permission_code)
                       FROM identity.role_permission rp WHERE rp.role_code = r.code), '{}') AS permissions,
           (SELECT count(*)::int FROM identity."user" u
             WHERE u.role_code = r.code AND u.deactivated_at IS NULL) AS "userCount"
      FROM identity.role r
     ${code === undefined ? sql`` : sql`WHERE r.code = ${code}`}
     ORDER BY r.code`);
  return rows;
}

/** Locks one role row for the rest of the transaction. */
export async function lockRole(db: DbExecutor, code: string): Promise<boolean> {
  const { rows } = await db.execute(
    sql`SELECT 1 FROM identity.role WHERE code = ${code} FOR UPDATE`,
  );
  return rows.length > 0;
}

export async function insertRole(
  db: DbExecutor,
  values: { code: string; sessionClass: string; nameRo: string; nameRu: string; nameEn: string },
): Promise<void> {
  await db.insert(role).values({ ...values, isBuiltin: false });
}

export async function updateRoleRow(
  db: DbExecutor,
  code: string,
  values: { sessionClass: string; nameRo?: string; nameRu?: string; nameEn?: string },
): Promise<void> {
  await db.update(role).set(values).where(eq(role.code, code));
}

/** Makes the role's permissions exactly `permissions`. */
export async function replaceRolePermissions(
  db: DbExecutor,
  code: string,
  permissions: readonly string[],
): Promise<void> {
  await db.delete(rolePermission).where(eq(rolePermission.roleCode, code));
  if (permissions.length === 0) return;
  await db
    .insert(rolePermission)
    .values(permissions.map((permissionCode) => ({ roleCode: code, permissionCode })));
}

/** Deletes a custom role nobody holds (deactivated users included). */
export async function deleteCustomRole(db: DbExecutor, code: string): Promise<boolean> {
  const [held] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(user)
    .where(eq(user.roleCode, code));
  if ((held?.n ?? 0) > 0) return false;
  await db.delete(rolePermission).where(eq(rolePermission.roleCode, code));
  await db.delete(role).where(and(eq(role.code, code), eq(role.isBuiltin, false)));
  return true;
}
