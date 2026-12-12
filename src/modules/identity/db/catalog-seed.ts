import { and, eq, notInArray } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { PERMISSIONS, REQUIRES_2FA, ROLES, roleDefaults } from "../catalog";
import { permission, role, rolePermission } from "./schema";

/**
 * Writes the code catalog into the database (docs/DATABASE.md section 10).
 * Idempotent: roles and permissions are upserted, each role's defaults are
 * made to match code exactly. Permissions dropped from code stay as rows
 * (overrides may still point at them) but lose every role default, and the
 * resolver ignores unknown codes. Runs after every migration, as the owner.
 */
export async function syncCatalog(tx: DbExecutor): Promise<void> {
  for (const code of ROLES) {
    await tx
      .insert(role)
      .values({ code, requires2fa: REQUIRES_2FA.has(code) })
      .onConflictDoUpdate({ target: role.code, set: { requires2fa: REQUIRES_2FA.has(code) } });
  }
  for (const entry of PERMISSIONS) {
    await tx
      .insert(permission)
      .values(entry)
      .onConflictDoUpdate({
        target: permission.code,
        set: { module: entry.module, sensitive: entry.sensitive },
      });
  }
  const known = PERMISSIONS.map((entry) => entry.code);
  await tx.delete(rolePermission).where(notInArray(rolePermission.permissionCode, known));
  for (const code of ROLES) {
    const defaults = [...roleDefaults(code)];
    await tx
      .delete(rolePermission)
      .where(
        and(eq(rolePermission.roleCode, code), notInArray(rolePermission.permissionCode, defaults)),
      );
    await tx
      .insert(rolePermission)
      .values(defaults.map((permissionCode) => ({ roleCode: code, permissionCode })))
      .onConflictDoNothing();
  }
}
