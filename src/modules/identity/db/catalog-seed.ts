import { inArray, notInArray } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import {
  BUILTIN_SESSION_CLASS,
  EXPLICIT_ONLY_PERMISSIONS,
  GLOBAL_ADMIN,
  PERMISSIONS,
  REQUIRES_2FA,
  ROLES,
  roleDefaults,
} from "../catalog";
import { permission, role, rolePermission } from "./schema";

/**
 * Writes the code catalog into the database (docs/DATABASE.md section 10).
 * Runs after every migration, as the owner, and is idempotent:
 * - permissions are upserted; codes dropped from code lose every role link;
 * - a built-in role seen for the first time gets its code defaults;
 * - after that the Global Admin owns role permissions (ADR-045): a later run
 *   only adds a permission that is new in code to the built-in roles whose
 *   code defaults include it, and never undoes an edit;
 * - the Global Admin role always holds every permission but the explicit-only
 *   ones (ADR-061), which no role holds: their role rows are removed first,
 *   and the trigger from migration 0050 refuses new ones.
 * Custom roles are never touched, except that unknown codes are removed.
 */
export async function syncCatalog(tx: DbExecutor): Promise<void> {
  const known = PERMISSIONS.map((entry) => entry.code);
  const before = new Set(
    (await tx.select({ code: permission.code }).from(permission)).map((r) => r.code),
  );
  const newCodes = new Set(known.filter((code) => !before.has(code)));
  const existingRoles = new Set(
    (
      await tx
        .select({ code: role.code })
        .from(role)
        .where(inArray(role.code, [...ROLES]))
    ).map((r) => r.code),
  );

  for (const code of ROLES) {
    const values = {
      requires2fa: REQUIRES_2FA.has(code),
      isBuiltin: true,
      sessionClass: BUILTIN_SESSION_CLASS[code],
    };
    // A built-in role's session class stays as code says only when first written.
    await tx
      .insert(role)
      .values({ code, ...values })
      .onConflictDoUpdate({
        target: role.code,
        set: { requires2fa: values.requires2fa, isBuiltin: true },
      });
  }
  for (const entry of PERMISSIONS) {
    await tx
      .insert(permission)
      .values(entry)
      .onConflictDoUpdate({
        target: permission.code,
        set: { module: entry.module, sensitive: entry.sensitive, explicitOnly: entry.explicitOnly },
      });
  }
  await tx.delete(rolePermission).where(notInArray(rolePermission.permissionCode, known));
  await tx
    .delete(rolePermission)
    .where(inArray(rolePermission.permissionCode, [...EXPLICIT_ONLY_PERMISSIONS]));

  for (const code of ROLES) {
    const defaults = roleDefaults(code);
    const seed =
      code === GLOBAL_ADMIN || !existingRoles.has(code)
        ? defaults
        : defaults.filter((p) => newCodes.has(p));
    if (seed.length === 0) continue;
    await tx
      .insert(rolePermission)
      .values(seed.map((permissionCode) => ({ roleCode: code, permissionCode })))
      .onConflictDoNothing();
  }
}
