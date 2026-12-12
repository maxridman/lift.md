import { sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { GLOBAL_ADMIN } from "../catalog";

/**
 * Active staff users who hold a permission now, by the same rule as
 * `loadPermissions`: a Global Admin holds all; others by role default or an
 * unexpired grant, unless an unexpired revoke removes it.
 */
export async function selectPermissionHolders(
  db: DbExecutor,
  permission: string,
  now: Date,
): Promise<string[]> {
  const at = now.toISOString();
  const { rows } = await db.execute<{ id: string }>(sql`
    SELECT u.id FROM identity."user" u
     WHERE u.deactivated_at IS NULL AND NOT u.is_service_account
       AND (u.role_code = ${GLOBAL_ADMIN}
            OR ((EXISTS (SELECT 1 FROM identity.role_permission rp
                          WHERE rp.role_code = u.role_code AND rp.permission_code = ${permission})
                 OR EXISTS (SELECT 1 FROM identity.user_permission_override o
                             WHERE o.user_id = u.id AND o.permission_code = ${permission}
                               AND o.effect = 'grant' AND (o.expires_at IS NULL OR o.expires_at > ${at})))
                AND NOT EXISTS (SELECT 1 FROM identity.user_permission_override o
                                 WHERE o.user_id = u.id AND o.permission_code = ${permission}
                                   AND o.effect = 'revoke'
                                   AND (o.expires_at IS NULL OR o.expires_at > ${at}))))
     ORDER BY u.id`);
  return rows.map((r) => r.id);
}
