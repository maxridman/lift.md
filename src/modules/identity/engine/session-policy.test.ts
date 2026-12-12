import { checkSession, REFRESH_AFTER_MS, sessionPolicy } from "./session-policy";

const HOUR = 3_600_000;
const now = new Date("2026-12-12T10:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);
const ahead = (ms: number) => new Date(now.getTime() + ms);

describe("sessionPolicy", () => {
  it("gives field roles 30 days and no idle limit", () => {
    expect(sessionPolicy("technician")).toEqual({ lifetimeMs: 30 * 24 * HOUR, idleMs: null });
    expect(sessionPolicy("installation").lifetimeMs).toBe(30 * 24 * HOUR);
  });

  it("gives both admins, accounting and management 7 days with a 12 h idle limit", () => {
    for (const role of ["global_admin", "admin", "accounting", "management"] as const) {
      expect(sessionPolicy(role)).toEqual({ lifetimeMs: 7 * 24 * HOUR, idleMs: 12 * HOUR });
    }
  });

  it("gives other office roles 7 days and no idle limit", () => {
    expect(sessionPolicy("sales")).toEqual({ lifetimeMs: 7 * 24 * HOUR, idleMs: null });
  });
});

describe("checkSession", () => {
  it("expires at the exact expiry instant", () => {
    expect(checkSession("sales", { expiresAt: now, lastSeenAt: ago(1) }, now)).toEqual({
      kind: "expired",
    });
  });

  it("ends an admin session after 12 h without a request", () => {
    const session = { expiresAt: ahead(HOUR), lastSeenAt: ago(12 * HOUR) };
    expect(checkSession("admin", session, now)).toEqual({ kind: "idle" });
    expect(checkSession("sales", session, now).kind).toBe("active");
  });

  it("keeps a recent session without writing", () => {
    const session = { expiresAt: ahead(HOUR), lastSeenAt: ago(REFRESH_AFTER_MS - 1) };
    expect(checkSession("admin", session, now)).toEqual({ kind: "active", refresh: null });
  });

  it("slides the expiry by the role's lifetime after the refresh interval", () => {
    const session = { expiresAt: ahead(HOUR), lastSeenAt: ago(REFRESH_AFTER_MS) };
    expect(checkSession("technician", session, now)).toEqual({
      kind: "active",
      refresh: { expiresAt: ahead(30 * 24 * HOUR) },
    });
  });
});
