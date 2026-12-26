import { describe, expect, it } from "vitest";

import type { PermissionCode } from "@/platform/actor";

import {
  SETTINGS_GROUPS,
  SETTINGS_PATHS,
  SETTINGS_PERMISSIONS,
  visibleSettings,
} from "./settings-catalog";

describe("settings catalog", () => {
  it("lists every settings page once", () => {
    expect(SETTINGS_PATHS).toHaveLength(13);
    expect(new Set(SETTINGS_PATHS).size).toBe(SETTINGS_PATHS.length);
  });

  it("shows a Global Admin every group", () => {
    expect(visibleSettings(() => true).map((g) => g.id)).toEqual(SETTINGS_GROUPS.map((g) => g.id));
  });

  it("shows only the links a permission opens and drops empty groups", () => {
    const held = new Set<PermissionCode>(["bank.read"]);
    const groups = visibleSettings((p) => held.has(p));
    expect(groups.map((g) => g.id)).toEqual(["bank"]);
    expect(groups[0]?.links.map((l) => l.href)).toEqual([
      "/bank/settings/accounts",
      "/bank/settings/categories",
    ]);
  });

  it("shows nothing without any settings permission", () => {
    expect(visibleSettings(() => false)).toEqual([]);
    expect(SETTINGS_PERMISSIONS).toContain("tenders.settings");
  });
});
