import {
  type PermissionCode,
  type SystemActor,
  systemActor,
  type UserActor,
} from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";

import {
  type ActiveUserRow,
  deleteSession,
  selectActiveSessionUser,
  selectActiveUser,
  selectOverrides,
  selectRolePermissions,
  touchSession,
} from "../db/actor";
import { GLOBAL_ADMIN } from "../catalog";
import {
  effectivePermissions,
  globalAdminPermissions,
  type PermissionOverride,
} from "../engine/effective";
import {
  checkSession,
  SESSION_CLASSES,
  type SessionClass,
  type SessionOrigin,
} from "../engine/session-policy";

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
  const found = await selectActiveSessionUser(db, { token }, lookup.now);
  if (!found || !CLASSES.has(found.sessionClass)) return null;
  const check = checkFound(found, lookup.now);
  if (check.kind !== "active") {
    await deleteSession(db, found.sessionId);
    return null;
  }
  if (check.refresh) {
    await touchSession(db, found.sessionId, lookup.now, check.refresh.expiresAt);
  }
  return userActor(db, found, lookup);
}

const originOf = (found: ActiveUserRow): SessionOrigin =>
  found.sessionOrigin === "telegram" ? "telegram" : "password";

const checkFound = (found: ActiveUserRow, now: Date) =>
  checkSession(
    found.sessionClass as SessionClass,
    { expiresAt: found.expiresAt, lastSeenAt: found.lastSeenAt, remember: found.sessionRemember },
    now,
    originOf(found),
  );

async function userActor(
  db: DbExecutor,
  found: ActiveUserRow,
  lookup: { requestId: string; now: Date; ip?: string; userAgent?: string },
): Promise<UserActor> {
  const permissions = await loadPermissions(db, found.id, found.roleCode, lookup.now);
  return {
    kind: "user",
    userId: found.id,
    role: found.roleCode,
    permissions,
    requestId: lookup.requestId,
    locale: LOCALES.has(found.locale) ? (found.locale as UserActor["locale"]) : "ro",
    name: found.name,
    email: found.email,
    field: found.sessionClass === "field",
    viaTelegram: originOf(found) === "telegram",
    sessionId: found.sessionId,
    ...(lookup.ip ? { ip: lookup.ip } : {}),
    ...(lookup.userAgent ? { userAgent: lookup.userAgent } : {}),
  };
}

/**
 * The same actor for a call with the voice secretary (ADR-123), which outlives
 * the request that started it: built again before every answer from the session
 * the call was started in, so a sign-out, a withdrawn right or a deactivated
 * user stops the next answer. It never moves the session forward. Like
 * actorForSession, it builds an actor and so has none to authorize.
 */
export async function actorForOpenSession(
  db: DbExecutor,
  lookup: { userId: string; sessionId: string; requestId: string; now: Date },
): Promise<UserActor | null> {
  const found = await selectActiveSessionUser(db, { sessionId: lookup.sessionId }, lookup.now);
  if (!found || found.id !== lookup.userId || !CLASSES.has(found.sessionClass)) return null;
  if (checkFound(found, lookup.now).kind !== "active") return null;
  return userActor(db, found, lookup);
}

async function loadPermissions(
  db: DbExecutor,
  userId: string,
  roleCode: string,
  now: Date,
): Promise<ReadonlySet<PermissionCode>> {
  const overrides = (await selectOverrides(db, userId)).filter(
    (o): o is PermissionOverride => o.effect === "grant" || o.effect === "revoke",
  );
  // A Global Admin holds every permission from code, whatever the tables say
  // (ADR-045), except the explicit-only ones, which need a grant (ADR-061).
  if (roleCode === GLOBAL_ADMIN) return globalAdminPermissions(overrides, now);
  return effectivePermissions(await selectRolePermissions(db, roleCode), overrides, now);
}

/**
 * The actor for a job the worker runs on a user's behalf, such as an import
 * commit: the user's permissions as they are now, loaded fresh, so a revoked
 * permission or a deactivated user stops the job. Null for an inactive user.
 * Like actorForSession, this builds an actor and so has none to authorize.
 */
export async function actorOnBehalfOf(
  db: DbExecutor,
  options: { userId: string; job: string; requestId: string; now: Date },
): Promise<SystemActor | null> {
  const found = await selectActiveUser(db, options.userId);
  if (!found) return null;
  const permissions = await loadPermissions(db, found.id, found.roleCode, options.now);
  return systemActor(`worker:${options.job}`, [...permissions], {
    requestId: options.requestId,
    onBehalfOf: found.id,
    onBehalfOfRole: found.roleCode,
  });
}
