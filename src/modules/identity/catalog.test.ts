import { PERMISSION_CODES, ROLE_CODES } from "@/platform/actor";

import { PERMISSIONS, roleDefaults, SENSITIVE_PERMISSIONS } from "./catalog";

describe("identity catalog", () => {
  it("describes every permission the application defines, once", () => {
    expect(PERMISSIONS.map((p) => p.code).sort()).toEqual([...PERMISSION_CODES].sort());
  });

  it("gives every role the self-service and register read permissions", () => {
    for (const role of ROLE_CODES) {
      expect(roleDefaults(role)).toEqual(
        expect.arrayContaining(["identity.self.manage", "register.read"]),
      );
    }
  });

  it("lists no permission twice for a role", () => {
    for (const role of ROLE_CODES) {
      expect(new Set(roleDefaults(role)).size).toBe(roleDefaults(role).length);
    }
  });

  it("keeps separation of duties: admin approves no money documents and sets no fees", () => {
    const admin = roleDefaults("admin");
    for (const money of [
      "billing.statement.approve",
      "billing.payment.write",
      "register.fee.write",
    ]) {
      expect(admin).not.toContain(money);
    }
    expect(admin).toContain("identity.user.manage");
  });

  it("gives the global admin every right of every role, and only those (ADR-043)", () => {
    const union = new Set(ROLE_CODES.filter((r) => r !== "global_admin").flatMap(roleDefaults));
    expect(new Set(roleDefaults("global_admin"))).toEqual(union);
    expect(roleDefaults("global_admin")).toEqual(
      expect.arrayContaining([
        "identity.user.manage",
        "billing.statement.approve",
        "register.fee.write",
      ]),
    );
  });

  it("marks the sensitive permissions of docs/SECURITY.md", () => {
    expect(
      PERMISSIONS.filter((p) => p.sensitive)
        .map((p) => p.code)
        .sort(),
    ).toEqual([...SENSITIVE_PERMISSIONS].sort());
    expect(PERMISSIONS.find((p) => p.code === "billing.read")).toMatchObject({
      module: "billing",
      sensitive: false,
    });
  });
});
