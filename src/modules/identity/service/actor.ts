import { ROLE_CODES, type RoleCode, type UserActor } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";

import { selectActiveSessionUser, selectOverrides, selectRolePermissions } from "../db/actor";
import { effectivePermissions, type PermissionOverride } from "../engine/effective";

/**
 * Builds the ActorContext for a request from a session token (docs/SECURITY.md
 * section 3). No actor for an unknown or expired session or a deactivated
 * user, so deactivation takes effect on the next request. Permissions are
 * loaded fresh every time; nothing is cached across requests.
 *
 * Service accounts never get a session actor (they use API keys, SECURITY.md
 * section 6). The token is the bare session token; the caller unsigns the
 * cookie first (phase 5). This is how a request becomes an actor, so it has
 * no actor to authorize.
 */
export interface SessionLookup {
  sessionToken: string;
  requestId: string;
  now: Date;
  ip?: string;
  userAgent?: string;
}

const ROLES: ReadonlySet<string> = new Set(ROLE_CODES);
const LOCALES = new Set(["ro", "ru", "en"]);

export async function actorForSession(
  db: DbExecutor,
  lookup: SessionLookup,
): Promise<UserActor | null> {
  const token = lookup.sessionToken;
  if (token.length === 0 || token.length > 512) return null;
  const found = await selectActiveSessionUser(db, token, lookup.now);
  if (!found || !ROLES.has(found.roleCode)) return null;
  const [defaults, overrides] = await Promise.all([
    selectRolePermissions(db, found.roleCode),
    selectOverrides(db, found.id),
  ]);
  const permissions = effectivePermissions(
    defaults,
    overrides.filter((o): o is PermissionOverride => o.effect === "grant" || o.effect === "revoke"),
    lookup.now,
  );
  return {
    kind: "user",
    userId: found.id,
    role: found.roleCode as RoleCode,
    permissions,
    requestId: lookup.requestId,
    locale: LOCALES.has(found.locale) ? (found.locale as UserActor["locale"]) : "ro",
    ...(lookup.ip ? { ip: lookup.ip } : {}),
    ...(lookup.userAgent ? { userAgent: lookup.userAgent } : {}),
  };
}
