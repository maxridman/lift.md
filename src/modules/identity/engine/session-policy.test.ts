import { BUILTIN_SESSION_CLASS } from "../catalog";

import { checkSession, REFRESH_AFTER_MS, sessionPolicy } from "./session-policy";

const HOUR = 3_600_000;
const now = new Date("2026-12-12T10:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);
const ahead = (ms: number) => new Date(now.getTime() + ms);

describe("sessionPolicy", () => {
  it("gives field roles 30 days and no idle limit", () => {
    expect(sessionPolicy("field")).toEqual({ lifetimeMs: 30 * 24 * HOUR, idleMs: null });
  });

  it("gives office roles with money or user rights 7 days with a 12 h idle limit", () => {
    expect(sessionPolicy("office_idle")).toEqual({ lifetimeMs: 7 * 24 * HOUR, idleMs: 12 * HOUR });
  });

  it("maps the built-in roles to their session class", () => {
    for (const role of ["global_admin", "admin", "accounting", "management"] as const) {
      expect(BUILTIN_SESSION_CLASS[role]).toBe("office_idle");
    }
    expect(BUILTIN_SESSION_CLASS.technician).toBe("field");
    expect(BUILTIN_SESSION_CLASS.installation).toBe("field");
    expect(BUILTIN_SESSION_CLASS.sales).toBe("office");
  });

  it("gives other office roles 7 days and no idle limit", () => {
    expect(sessionPolicy("office")).toEqual({ lifetimeMs: 7 * 24 * HOUR, idleMs: null });
  });
});

describe("checkSession", () => {
  it("expires at the exact expiry instant", () => {
    expect(checkSession("office", { expiresAt: now, lastSeenAt: ago(1) }, now)).toEqual({
      kind: "expired",
    });
  });

  it("ends an admin session after 12 h without a request", () => {
    const session = { expiresAt: ahead(HOUR), lastSeenAt: ago(12 * HOUR) };
    expect(checkSession("office_idle", session, now)).toEqual({ kind: "idle" });
    expect(checkSession("office", session, now).kind).toBe("active");
  });

  it("keeps a recent session without writing", () => {
    const session = { expiresAt: ahead(HOUR), lastSeenAt: ago(REFRESH_AFTER_MS - 1) };
    expect(checkSession("office_idle", session, now)).toEqual({ kind: "active", refresh: null });
  });

  it("slides the expiry by the role's lifetime after the refresh interval", () => {
    const session = { expiresAt: ahead(HOUR), lastSeenAt: ago(REFRESH_AFTER_MS) };
    expect(checkSession("field", session, now)).toEqual({
      kind: "active",
      refresh: { expiresAt: ahead(30 * 24 * HOUR) },
    });
  });

  it("keeps a Telegram session for 24 hours, sliding, whatever the role (ADR-066)", () => {
    expect(sessionPolicy("field", "telegram")).toEqual({ lifetimeMs: 24 * HOUR, idleMs: null });
    expect(sessionPolicy("office", "telegram")).toEqual({ lifetimeMs: 24 * HOUR, idleMs: null });
    expect(sessionPolicy("field", "password")).toEqual(sessionPolicy("field"));
    const session = { expiresAt: ahead(HOUR), lastSeenAt: ago(REFRESH_AFTER_MS) };
    expect(checkSession("field", session, now, "telegram")).toEqual({
      kind: "active",
      refresh: { expiresAt: ahead(24 * HOUR) },
    });
    // The idle limit of a 2FA role still applies to anything it holds.
    const quiet = { expiresAt: ahead(HOUR), lastSeenAt: ago(12 * HOUR) };
    expect(checkSession("office_idle", quiet, now, "telegram")).toEqual({ kind: "idle" });
  });

  it("cuts a remembered session back when its role no longer allows 30 days", () => {
    const session = { expiresAt: ahead(29 * 24 * HOUR), lastSeenAt: ago(60_000), remember: true };
    expect(checkSession("office_idle", session, now)).toEqual({
      kind: "active",
      refresh: { expiresAt: ahead(7 * 24 * HOUR) },
    });
    expect(checkSession("office", session, now)).toEqual({ kind: "active", refresh: null });
  });
});
