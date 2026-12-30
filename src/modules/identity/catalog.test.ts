import { PERMISSION_CODES, ROLE_CODES } from "@/platform/actor";

import {
  EXPLICIT_ONLY_PERMISSIONS,
  PERMISSIONS,
  roleDefaults,
  SENSITIVE_PERMISSIONS,
} from "./catalog";
import { permissionsBySection, rolePermissionsBySection } from "./ui/permission-groups";

describe("identity catalog", () => {
  it("describes every permission the application defines, once", () => {
    expect(PERMISSIONS.map((p) => p.code).sort()).toEqual([...PERMISSION_CODES].sort());
  });

  it("gives every role the self-service, register, help, suggestions and news permissions", () => {
    for (const role of ROLE_CODES) {
      expect(roleDefaults(role)).toEqual(
        expect.arrayContaining([
          "identity.self.manage",
          "register.read",
          "help.read",
          "currency.read",
          "suggestions.submit",
          "news.read",
          "news.propose",
        ]),
      );
    }
  });

  it("lets every role see the elevator map and lets the field and servicing roles move pins (ADR-071)", () => {
    for (const role of ROLE_CODES) expect(roleDefaults(role)).toContain("register.map.read");
    const movers = ROLE_CODES.filter((r) => roleDefaults(r).includes("register.location.write"));
    expect(movers.sort()).toEqual(
      ["admin", "global_admin", "installation", "servicing", "technician"].sort(),
    );
  });

  it("lets the office, field and servicing roles set an elevator's photo", () => {
    const setters = ROLE_CODES.filter((r) => roleDefaults(r).includes("register.elevator.photo"));
    expect(setters.sort()).toEqual(
      ["admin", "global_admin", "installation", "servicing", "technician"].sort(),
    );
  });

  it("lets the office, field and servicing roles add a missing serial number", () => {
    const adders = ROLE_CODES.filter((r) => roleDefaults(r).includes("register.elevator.serial"));
    expect(adders.sort()).toEqual(
      ["admin", "global_admin", "installation", "servicing", "technician"].sort(),
    );
  });

  it("lets the same roles set the dispatcher link and UPS (ADR-118)", () => {
    for (const role of ROLE_CODES) {
      const defaults = roleDefaults(role);
      expect(defaults.includes("register.elevator.link_ups")).toBe(
        defaults.includes("register.elevator.serial"),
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

  it("gives the Global Admin every permission but the explicit-only ones (ADR-045, ADR-061)", () => {
    expect([...roleDefaults("global_admin")].sort()).toEqual(
      PERMISSION_CODES.filter((c) => !EXPLICIT_ONLY_PERMISSIONS.includes(c)).sort(),
    );
  });

  it("keeps payroll explicit-only and sensitive, and out of every role", () => {
    expect([...EXPLICIT_ONLY_PERMISSIONS].sort()).toEqual([
      "payroll.approve",
      "payroll.read",
      "payroll.write",
    ]);
    for (const code of EXPLICIT_ONLY_PERMISSIONS) {
      expect(SENSITIVE_PERMISSIONS).toContain(code);
      expect(PERMISSIONS.find((p) => p.code === code)).toMatchObject({ explicitOnly: true });
      for (const role of ROLE_CODES) expect(roleDefaults(role)).not.toContain(code);
    }
    expect(PERMISSIONS.find((p) => p.code === "billing.read")).toMatchObject({
      explicitOnly: false,
    });
  });

  it("gives office roles mail and Files, admin their management, Global Admin the signatures (ADR-065)", () => {
    const office = [
      "mail.connect",
      "mail.client.read",
      "mail.inbox.read",
      "mail.inbox.work",
      "files.shared",
    ];
    for (const role of ROLE_CODES) {
      expect(roleDefaults(role)).toContain("files.private");
      if (role === "technician" || role === "installation") {
        for (const code of office) expect(roleDefaults(role)).not.toContain(code);
      } else {
        expect(roleDefaults(role)).toEqual(expect.arrayContaining(office));
      }
    }
    for (const code of ["mail.inbox.manage", "mail.erase", "files.manage"] as const) {
      expect(SENSITIVE_PERMISSIONS).toContain(code);
      expect(ROLE_CODES.filter((r) => roleDefaults(r).includes(code)).sort()).toEqual([
        "admin",
        "global_admin",
      ]);
    }
    // Other people's My Files: the Global Admin alone, not the Administrator (ADR-111).
    expect(SENSITIVE_PERMISSIONS).toContain("files.private.read_all");
    expect(ROLE_CODES.filter((r) => roleDefaults(r).includes("files.private.read_all"))).toEqual([
      "global_admin",
    ]);
    expect(SENSITIVE_PERMISSIONS).toContain("mail.signature.manage");
    expect(ROLE_CODES.filter((r) => roleDefaults(r).includes("mail.signature.manage"))).toEqual([
      "global_admin",
    ]);
  });

  it("gives role management to the Global Admin only", () => {
    for (const role of ROLE_CODES.filter((r) => r !== "global_admin")) {
      expect(roleDefaults(role)).not.toContain("identity.role.manage");
    }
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

  it("puts every permission in exactly one section of the user and role pages", () => {
    const codes = (sections: ReturnType<typeof permissionsBySection>) =>
      sections.flatMap((s) => s.subsections.flatMap((sub) => sub.codes));
    expect(codes(permissionsBySection()).sort()).toEqual([...PERMISSION_CODES].sort());
    const explicitOnly = new Set<string>(EXPLICIT_ONLY_PERMISSIONS);
    expect(codes(rolePermissionsBySection()).sort()).toEqual(
      PERMISSION_CODES.filter((c) => !explicitOnly.has(c)).sort(),
    );
    for (const section of rolePermissionsBySection()) {
      for (const sub of section.subsections) expect(sub.codes).not.toHaveLength(0);
    }
  });
});
