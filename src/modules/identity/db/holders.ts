import { sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { GLOBAL_ADMIN, isExplicitOnly } from "../catalog";

/**
 * Active staff users who hold a permission now, by the same rule as
 * `loadPermissions`: a Global Admin holds all; others by role default or an
 * unexpired grant, unless an unexpired revoke removes it. An explicit-only
 * permission (ADR-061) is held by an unexpired grant alone, Global Admin or not.
 */
export async function selectPermissionHolders(
  db: DbExecutor,
  permission: string,
  now: Date,
): Promise<string[]> {
  return (await selectStaff(db, permission, now)).map((u) => u.id).sort();
}

/** The same people with their name and role, by name (for pickers and history). */
export async function selectStaff(
  db: DbExecutor,
  permission: string,
  now: Date,
): Promise<{ id: string; name: string; roleCode: string }[]> {
  const at = now.toISOString();
  // Explicit-only: neither the Global Admin role nor any role gives it.
  const byRole = !isExplicitOnly(permission);
  const { rows } = await db.execute<{ id: string; name: string; role_code: string }>(sql`
    SELECT u.id, u.name, u.role_code FROM identity."user" u
     WHERE u.deactivated_at IS NULL AND NOT u.is_service_account
       AND ((${byRole}::boolean AND u.role_code = ${GLOBAL_ADMIN})
            OR (((${byRole}::boolean AND EXISTS (SELECT 1 FROM identity.role_permission rp
                          WHERE rp.role_code = u.role_code AND rp.permission_code = ${permission}))
                 OR EXISTS (SELECT 1 FROM identity.user_permission_override o
                             WHERE o.user_id = u.id AND o.permission_code = ${permission}
                               AND o.effect = 'grant' AND (o.expires_at IS NULL OR o.expires_at > ${at})))
                AND NOT EXISTS (SELECT 1 FROM identity.user_permission_override o
                                 WHERE o.user_id = u.id AND o.permission_code = ${permission}
                                   AND o.effect = 'revoke'
                                   AND (o.expires_at IS NULL OR o.expires_at > ${at}))))
     ORDER BY u.name, u.id`);
  return rows.map((r) => ({ id: r.id, name: r.name, roleCode: r.role_code }));
}
