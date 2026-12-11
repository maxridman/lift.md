import type { RoleCode } from "@/platform/actor";

/**
 * Session lifetimes per role (docs/SECURITY.md section 1). Pure: callers pass
 * the clock. Sessions slide: each request older than REFRESH_AFTER_MS moves
 * the expiry to now + lifetime. Roles with an idle limit lose the session
 * after that long without a request.
 */
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const REFRESH_AFTER_MS = HOUR;

const FIELD_ROLES: ReadonlySet<RoleCode> = new Set(["technician", "installation"]);
const IDLE_ROLES: ReadonlySet<RoleCode> = new Set(["admin", "accounting", "management"]);

export interface SessionPolicy {
  lifetimeMs: number;
  idleMs: number | null;
}

export function sessionPolicy(role: RoleCode): SessionPolicy {
  return {
    lifetimeMs: FIELD_ROLES.has(role) ? 30 * DAY : 7 * DAY,
    idleMs: IDLE_ROLES.has(role) ? 12 * HOUR : null,
  };
}

export type SessionCheck =
  { kind: "expired" } | { kind: "idle" } | { kind: "active"; refresh: { expiresAt: Date } | null };

/** Decides whether a session still holds at `now`, and whether to slide it. */
export function checkSession(
  role: RoleCode,
  session: { expiresAt: Date; lastSeenAt: Date },
  now: Date,
): SessionCheck {
  if (session.expiresAt.getTime() <= now.getTime()) return { kind: "expired" };
  const { lifetimeMs, idleMs } = sessionPolicy(role);
  const quiet = now.getTime() - session.lastSeenAt.getTime();
  if (idleMs !== null && quiet >= idleMs) return { kind: "idle" };
  return {
    kind: "active",
    refresh: quiet >= REFRESH_AFTER_MS ? { expiresAt: new Date(now.getTime() + lifetimeMs) } : null,
  };
}
