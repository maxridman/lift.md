import fc from "fast-check";

import { PERMISSION_CODES, type PermissionCode } from "@/platform/actor";

import { EXPLICIT_ONLY_PERMISSIONS } from "../catalog";
import { effectivePermissions, globalAdminPermissions, type PermissionOverride } from "./effective";

const now = new Date("2027-03-01T12:00:00Z");
const later = new Date("2027-03-02T00:00:00Z");
const earlier = new Date("2027-02-28T00:00:00Z");

const grant = (code: PermissionCode, expiresAt: Date | null = null): PermissionOverride => ({
  permission: code,
  effect: "grant",
  expiresAt,
});
const revoke = (code: PermissionCode, expiresAt: Date | null = null): PermissionOverride => ({
  permission: code,
  effect: "revoke",
  expiresAt,
});

describe("effectivePermissions", () => {
  it("is the role's defaults when there are no overrides", () => {
    expect([...effectivePermissions(["register.read", "billing.read"], [], now)].sort()).toEqual([
      "billing.read",
      "register.read",
    ]);
  });

  it("adds an active grant and removes an active revoke", () => {
    const result = effectivePermissions(
      ["register.read", "billing.read"],
      [grant("billing.period.reopen"), revoke("billing.read")],
      now,
    );
    expect([...result].sort()).toEqual(["billing.period.reopen", "register.read"]);
  });

  it("ignores overrides that expired, including one expiring exactly now", () => {
    const result = effectivePermissions(
      ["billing.read"],
      [grant("audit.read", earlier), revoke("billing.read", now)],
      now,
    );
    expect([...result]).toEqual(["billing.read"]);
  });

  it("applies overrides that expire later (holiday cover)", () => {
    const result = effectivePermissions(["billing.read"], [grant("audit.read", later)], now);
    expect(result.has("audit.read")).toBe(true);
  });

  it("never takes an explicit-only permission from a role, only from a grant (ADR-061)", () => {
    expect(
      effectivePermissions(["payroll.read", "billing.read"], [], now).has("payroll.read"),
    ).toBe(false);
    expect(effectivePermissions([], [grant("payroll.read")], now).has("payroll.read")).toBe(true);
    expect(
      effectivePermissions([], [grant("payroll.read", earlier)], now).has("payroll.read"),
    ).toBe(false);
  });

  it("gives a Global Admin everything but payroll, which needs an active grant", () => {
    const plain = globalAdminPermissions([], now);
    expect([...plain].sort()).toEqual(
      PERMISSION_CODES.filter((c) => !EXPLICIT_ONLY_PERMISSIONS.includes(c)).sort(),
    );
    const granted = globalAdminPermissions(
      [grant("payroll.read"), grant("payroll.write", earlier), revoke("billing.read")],
      now,
    );
    expect(granted.has("payroll.read")).toBe(true);
    expect(granted.has("payroll.write")).toBe(false);
    // Grants and revokes of other codes never apply to a Global Admin (ADR-045).
    expect(granted.has("billing.read")).toBe(true);
  });

  it("drops codes the application no longer knows", () => {
    const result = effectivePermissions(
      ["register.read", "legacy.thing" as PermissionCode],
      [grant("gone.too" as PermissionCode)],
      now,
    );
    expect([...result]).toEqual(["register.read"]);
  });

  it("matches the formula (role without explicit-only ∪ active grants) \\ active revokes", () => {
    const code = fc.constantFrom(...PERMISSION_CODES);
    const expiry = fc.option(fc.date({ min: earlier, max: later, noInvalidDate: true }), {
      nil: null,
    });
    const override = fc.record({
      permission: code,
      effect: fc.constantFrom("grant" as const, "revoke" as const),
      expiresAt: expiry,
    });
    fc.assert(
      fc.property(
        fc.uniqueArray(code),
        fc.uniqueArray(override, { selector: (o) => o.permission }),
        (role, overrides) => {
          const active = overrides.filter((o) => o.expiresAt === null || o.expiresAt > now);
          const expected = new Set<PermissionCode>(
            role.filter((c) => !EXPLICIT_ONLY_PERMISSIONS.includes(c)),
          );
          for (const o of active) if (o.effect === "grant") expected.add(o.permission);
          for (const o of active) if (o.effect === "revoke") expected.delete(o.permission);
          const actual = effectivePermissions(role, overrides, now);
          return actual.size === expected.size && [...expected].every((c) => actual.has(c));
        },
      ),
      { numRuns: 500 },
    );
  });

  it("lets a revoke win even when the role gives the permission", () => {
    fc.assert(
      fc.property(fc.constantFrom(...PERMISSION_CODES), (permission) => {
        const result = effectivePermissions([permission], [revoke(permission)], now);
        return !result.has(permission);
      }),
    );
  });
});
