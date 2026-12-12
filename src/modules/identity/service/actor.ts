import { PERMISSION_CODES, type PermissionCode, type UserActor } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";

import {
  deleteSession,
  selectActiveSessionUser,
  selectOverrides,
  selectRolePermissions,
  touchSession,
} from "../db/actor";
import { GLOBAL_ADMIN } from "../catalog";
import { effectivePermissions, type PermissionOverride } from "../engine/effective";
import { checkSession, SESSION_CLASSES, type SessionClass } from "../engine/session-policy";

/**
 * Builds the ActorContext for a request from a session token (docs/SECURITY.md
 * section 3). No actor for an unknown or expired session or a deactivated
 * user, so deactivation takes effect on the next request. Permissions are
 * loaded fresh every time; nothing is cached across requests.
 *
 * Service accounts never get a session actor (they use API keys, SECURITY.md
 * section 6). The token is the bare session token; the caller has verified
 * the signed cookie. This also owns sliding expiry and the idle limit per
 * role (engine/session-policy): an idle session is deleted, an active one
 * older than five minutes is moved forward. Better Auth's own refresh is off. This is how a request becomes an actor, so it has
 * no actor to authorize.
 */
export interface SessionLookup {
  sessionToken: string;
  requestId: string;
  now: Date;
  ip?: string;
  userAgent?: string;
}

const CLASSES: ReadonlySet<string> = new Set(SESSION_CLASSES);
const LOCALES = new Set(["ro", "ru", "en"]);

export async function actorForSession(
  db: DbExecutor,
  lookup: SessionLookup,
): Promise<UserActor | null> {
  const token = lookup.sessionToken;
  if (token.length === 0 || token.length > 512) return null;
  const found = await selectActiveSessionUser(db, token, lookup.now);
  if (!found || !CLASSES.has(found.sessionClass)) return null;
  const check = checkSession(found.sessionClass as SessionClass, found, lookup.now);
  if (check.kind !== "active") {
    await deleteSession(db, found.sessionId);
    return null;
  }
  if (check.refresh) {
    await touchSession(db, found.sessionId, lookup.now, check.refresh.expiresAt);
  }
  const [defaults, overrides] = await Promise.all([
    selectRolePermissions(db, found.roleCode),
    selectOverrides(db, found.id),
  ]);
  // A Global Admin holds every permission from code, whatever the tables say (ADR-045).
  const permissions: ReadonlySet<PermissionCode> =
    found.roleCode === GLOBAL_ADMIN
      ? new Set(PERMISSION_CODES)
      : effectivePermissions(
          defaults,
          overrides.filter(
            (o): o is PermissionOverride => o.effect === "grant" || o.effect === "revoke",
          ),
          lookup.now,
        );
  return {
    kind: "user",
    userId: found.id,
    role: found.roleCode,
    permissions,
    requestId: lookup.requestId,
    locale: LOCALES.has(found.locale) ? (found.locale as UserActor["locale"]) : "ro",
    name: found.name,
    email: found.email,
    ...(lookup.ip ? { ip: lookup.ip } : {}),
    ...(lookup.userAgent ? { userAgent: lookup.userAgent } : {}),
  };
}
