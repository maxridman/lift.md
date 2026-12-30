import { describe, expect, it } from "vitest";

import { roleDefaults } from "@/modules/identity/catalog";
import type { BuiltinRole, PermissionCode, UserActor } from "@/platform/actor";

import { homeAudience } from "./home-audience";

const actor = (permissions: readonly PermissionCode[]): UserActor => ({
  kind: "user",
  userId: "0194f1c2-0000-7000-8000-000000000001",
  role: "custom",
  permissions: new Set(permissions),
  requestId: "r",
});

describe("homeAudience", () => {
  it.each<[BuiltinRole, string]>([
    ["global_admin", "management"],
    ["management", "management"],
    ["accounting", "accounting"],
    ["servicing", "servicing"],
    ["installation_head", "installation"],
    ["sales", "sales"],
    ["projects", "projects"],
    ["admin", "general"],
    ["legal", "general"],
    ["procurement", "general"],
  ])("gives %s the %s page", (role, audience) => {
    expect(homeAudience(actor(roleDefaults(role)))).toBe(audience);
  });

  it("follows permissions, not the role, so a custom role gets a fitting page", () => {
    expect(homeAudience(actor(["servicing.idle.confirm"]))).toBe("servicing");
    expect(homeAudience(actor([]))).toBe("general");
  });
});
