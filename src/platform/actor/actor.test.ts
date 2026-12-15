import { describe, expect, it } from "vitest";

import { Forbidden } from "../problem/problem";
import {
  actingUser,
  type ActorContext,
  authorize,
  can,
  PERMISSION_CODES,
  ROLE_CODES,
  systemActor,
} from "./actor";

const accountant: ActorContext = {
  kind: "user",
  userId: "00000000-0000-7000-8000-000000000001",
  role: "accounting",
  permissions: new Set(["register.read", "billing.read"]),
  requestId: "0193f1c2-0000-7000-8000-00000000000a",
};

describe("authorize", () => {
  it("returns quietly when the actor holds the permission", () => {
    expect(() => authorize(accountant, "billing.read")).not.toThrow();
  });

  it("throws Forbidden, naming the permission for logs only", () => {
    let thrown: unknown;
    try {
      authorize(accountant, "identity.user.manage");
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Forbidden);
    expect((thrown as Forbidden).permission).toBe("identity.user.manage");
  });

  it("checks system actors against their own explicit permissions", () => {
    const relay = systemActor("worker:outbox", ["audit.read"], { requestId: "r" });
    expect(relay.kind).toBe("system");
    expect(() => authorize(relay, "audit.read")).not.toThrow();
    expect(() => authorize(relay, "billing.read")).toThrow(Forbidden);
  });
});

describe("can (M0 stub with the M1 signature)", () => {
  it("allows a permission the actor holds", () => {
    expect(can(accountant, "billing.read")).toBe(true);
  });

  it("denies a permission the actor lacks", () => {
    expect(can(accountant, "identity.user.manage")).toBe(false);
  });

  it("denies everything when there is no actor", () => {
    expect(can(null, "register.read")).toBe(false);
  });

  it("rejects unknown permission codes at compile time", () => {
    // @ts-expect-error: not a permission code
    expect(can(accountant, "register.everything")).toBe(false);
  });
});

describe("catalog", () => {
  it("lists the eleven department roles and the global admin from SECURITY.md", () => {
    expect(ROLE_CODES).toHaveLength(12);
    expect(ROLE_CODES).toContain("technician");
    expect(ROLE_CODES).toContain("global_admin");
  });

  it("uses dotted lowercase codes only", () => {
    for (const code of PERMISSION_CODES) expect(code).toMatch(/^[a-z_]+(\.[a-z_]+)+$/);
  });
});

describe("actingUser", () => {
  it("is the user, or the user a worker acts for; a bare worker is refused", () => {
    expect(actingUser(accountant)).toBe(accountant.kind === "user" ? accountant.userId : "");
    const forUser = systemActor("worker:x", [], { requestId: "r", onBehalfOf: "u-1" });
    expect(actingUser(forUser)).toBe("u-1");
    const bare = systemActor("worker:x", [], { requestId: "r" });
    expect(() => actingUser(bare, "bank.import")).toThrow(Forbidden);
  });
});
