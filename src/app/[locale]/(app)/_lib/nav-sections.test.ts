import { describe, expect, it } from "vitest";

import { ROLE_CODES } from "@/platform/actor";

import { defaultNavSections, NAV_SECTIONS } from "./nav-sections";

describe("defaultNavSections", () => {
  it("opens the department's own section", () => {
    expect(defaultNavSections("accounting")).toEqual(["finance"]);
    expect(defaultNavSections("servicing")).toEqual(["servicing"]);
    expect(defaultNavSections("technician")).toEqual(["servicing"]);
    expect(defaultNavSections("procurement")).toEqual(["projects"]);
    expect(defaultNavSections("installation")).toEqual(["projects"]);
    expect(defaultNavSections("legal")).toEqual(["sales"]);
    expect(defaultNavSections("admin")).toEqual(["admin"]);
  });

  it("opens nothing extra for roles without one department and for custom roles", () => {
    expect(defaultNavSections("global_admin")).toEqual([]);
    expect(defaultNavSections("management")).toEqual([]);
    expect(defaultNavSections("warehouse_custom")).toEqual([]);
    expect(defaultNavSections("__proto__")).toEqual([]);
  });

  it("maps every built-in role to a real section", () => {
    for (const role of ROLE_CODES) {
      for (const id of defaultNavSections(role)) expect(NAV_SECTIONS).toContain(id);
    }
  });
});
