/**
 * Session lifetimes per role (docs/SECURITY.md section 1). Pure: callers pass
 * the clock. Sessions slide: a request more than REFRESH_AFTER_MS after the last recorded one moves
 * the expiry to now + lifetime. Roles with an idle limit lose the session
 * after that long without a request.
 */
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Activity is written at most this often, so the idle limit is exact to 5 minutes. */
export const REFRESH_AFTER_MS = 5 * 60_000;

/**
 * How a role signs in (ADR-045): office staff 7 days; office staff with money
 * or user rights also lose the session after 12 h without a request; field
 * staff 30 days. Each role row in identity.role carries one. Plain office
 * staff may tick "Remember this device for 30 days" at sign-in (Max
 * 2026-12-19); roles with money or user rights keep their 12 h idle limit.
 */
export const SESSION_CLASSES = ["office_idle", "office", "field"] as const;
export type SessionClass = (typeof SESSION_CLASSES)[number];

export interface SessionPolicy {
  lifetimeMs: number;
  idleMs: number | null;
}

/** How a session was opened (identity.session.origin). */
export const SESSION_ORIGINS = ["password", "telegram"] as const;
export type SessionOrigin = (typeof SESSION_ORIGINS)[number];

/**
 * A session opened from the Telegram Mini App lasts 24 hours (sliding) for
 * any role (ADR-066): Telegram signs the person in again on every launch, so
 * a long-lived cookie in its webview would add risk and nothing else.
 */
export function sessionPolicy(
  sessionClass: SessionClass,
  origin: SessionOrigin = "password",
  remember = false,
): SessionPolicy {
  if (origin === "telegram") {
    return { lifetimeMs: DAY, idleMs: sessionClass === "office_idle" ? 12 * HOUR : null };
  }
  const long = sessionClass === "field" || (sessionClass === "office" && remember);
  return {
    lifetimeMs: long ? 30 * DAY : 7 * DAY,
    idleMs: sessionClass === "office_idle" ? 12 * HOUR : null,
  };
}

export type SessionCheck =
  { kind: "expired" } | { kind: "idle" } | { kind: "active"; refresh: { expiresAt: Date } | null };

/** The login form sends this header ("1") when "Remember this device" is ticked. */
export const REMEMBER_DEVICE_HEADER = "x-lift-remember-device";

/** Decides whether a session still holds at `now`, and whether to slide it. */
export function checkSession(
  sessionClass: SessionClass,
  session: { expiresAt: Date; lastSeenAt: Date; remember?: boolean },
  now: Date,
  origin: SessionOrigin = "password",
): SessionCheck {
  if (session.expiresAt.getTime() <= now.getTime()) return { kind: "expired" };
  const { lifetimeMs, idleMs } = sessionPolicy(sessionClass, origin, session.remember ?? false);
  const quiet = now.getTime() - session.lastSeenAt.getTime();
  if (idleMs !== null && quiet >= idleMs) return { kind: "idle" };
  // A session longer than its role now allows (a remembered office device whose
  // user became Admin or Accounting) is cut back to the role's lifetime at once.
  const longest = now.getTime() + lifetimeMs;
  if (session.expiresAt.getTime() > longest) {
    return { kind: "active", refresh: { expiresAt: new Date(longest) } };
  }
  return {
    kind: "active",
    refresh: quiet >= REFRESH_AFTER_MS ? { expiresAt: new Date(now.getTime() + lifetimeMs) } : null,
  };
}
