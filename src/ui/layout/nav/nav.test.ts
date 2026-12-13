import { describe, expect, it } from "vitest";

import type { PermissionCode } from "@/platform/actor";

import {
  activeNavHref,
  activeSectionId,
  filterNav,
  flattenNav,
  isActiveHref,
  isSectionOpen,
  subgroupRuns,
  type NavGroup,
} from "./nav";

const Icon = () => null;

const groups: NavGroup[] = [
  {
    id: "main",
    label: "Main",
    items: [{ id: "dashboard", label: "Dashboard", href: "/", icon: Icon }],
  },
  {
    id: "register",
    label: "Register",
    items: [
      {
        id: "clients",
        label: "Clients",
        href: "/clients",
        icon: Icon,
        permission: "register.read",
      },
      { id: "import", label: "Import", href: "/import", icon: Icon, permission: "register.import" },
    ],
  },
  {
    id: "billing",
    label: "Billing",
    items: [
      { id: "finance", label: "Finance", href: "/finance", icon: Icon, permission: "billing.read" },
    ],
  },
];

const has =
  (...codes: PermissionCode[]) =>
  (code: PermissionCode) =>
    codes.includes(code);

describe("filterNav", () => {
  it("hides items the user may not see and keeps the order", () => {
    const result = filterNav(groups, has("register.read"));
    expect(result.map((g) => g.id)).toEqual(["main", "register"]);
    expect(result[1]?.items.map((i) => i.id)).toEqual(["clients"]);
  });

  it("hides an item from holders of its hiddenWith permission", () => {
    const home: NavGroup[] = [
      {
        id: "overview",
        label: "Overview",
        items: [
          {
            id: "home",
            label: "Home",
            href: "/",
            icon: Icon,
            hiddenWith: "reporting.overview.read",
          },
          {
            id: "overview",
            label: "Overview",
            href: "/overview",
            icon: Icon,
            permission: "reporting.overview.read",
          },
        ],
      },
    ];
    expect(filterNav(home, has())[0]?.items.map((i) => i.id)).toEqual(["home"]);
    expect(filterNav(home, has("reporting.overview.read"))[0]?.items.map((i) => i.id)).toEqual([
      "overview",
    ]);
  });

  it("drops groups that end up empty", () => {
    expect(filterNav(groups, has()).map((g) => g.id)).toEqual(["main"]);
  });

  it("shows an item with a list of permissions to holders of any of them", () => {
    const any: NavGroup[] = [
      {
        id: "billing",
        label: "Billing",
        items: [
          {
            id: "receivables",
            label: "Receivables",
            href: "/receivables",
            icon: Icon,
            permission: ["billing.read", "billing.receivables.read"],
          },
        ],
      },
    ];
    expect(filterNav(any, has("billing.receivables.read"))).toHaveLength(1);
    expect(filterNav(any, has("billing.read"))).toHaveLength(1);
    expect(filterNav(any, has("servicing.read"))).toHaveLength(0);
  });

  it("does not mutate the input", () => {
    filterNav(groups, has());
    expect(groups[1]?.items).toHaveLength(2);
  });
});

describe("flattenNav", () => {
  it("lists items with their group label for search", () => {
    expect(
      flattenNav(filterNav(groups, has("billing.read"))).map((i) => `${i.group}/${i.label}`),
    ).toEqual(["Main/Dashboard", "Billing/Finance"]);
  });
});

describe("isActiveHref", () => {
  it("matches exactly for the root and by prefix for sections", () => {
    expect(isActiveHref("/", "/")).toBe(true);
    expect(isActiveHref("/", "/clients")).toBe(false);
    expect(isActiveHref("/clients", "/clients/42")).toBe(true);
    expect(isActiveHref("/clients", "/clientsx")).toBe(false);
  });
});

describe("activeNavHref", () => {
  it("picks the most specific matching href so a parent section does not stay highlighted", () => {
    const hrefs = ["/ui-preview", "/ui-preview/screens/forms", "/ui-preview/screens/clients"];
    expect(activeNavHref(hrefs, "/ui-preview/screens/forms")).toBe("/ui-preview/screens/forms");
    expect(activeNavHref(hrefs, "/ui-preview/screens/clients/7")).toBe(
      "/ui-preview/screens/clients",
    );
    expect(activeNavHref(hrefs, "/ui-preview")).toBe("/ui-preview");
    expect(activeNavHref(hrefs, "/other")).toBeUndefined();
  });
});

describe("isSectionOpen", () => {
  const section = (id: string, foldable?: boolean): NavGroup => ({
    id,
    label: id,
    items: [],
    foldable,
  });

  it("keeps a section that can't fold open whatever was stored", () => {
    expect(
      isSectionOpen(section("overview", false), { stored: { overview: false }, defaults: [] }),
    ).toBe(true);
  });

  it("opens default and current-page sections until the user chooses", () => {
    expect(isSectionOpen(section("finance"), { defaults: ["finance"] })).toBe(true);
    expect(isSectionOpen(section("sales"), { defaults: [], activeSection: "sales" })).toBe(true);
    expect(isSectionOpen(section("admin"), { defaults: ["finance"], activeSection: "sales" })).toBe(
      false,
    );
  });

  it("lets the stored choice win both ways", () => {
    expect(
      isSectionOpen(section("finance"), { stored: { finance: false }, defaults: ["finance"] }),
    ).toBe(false);
    expect(isSectionOpen(section("admin"), { stored: { admin: true }, defaults: [] })).toBe(true);
  });
});

describe("activeSectionId", () => {
  it("finds the section of the active href", () => {
    expect(activeSectionId(groups, "/clients")).toBe("register");
    expect(activeSectionId(groups, "/nowhere")).toBeUndefined();
    expect(activeSectionId(groups, undefined)).toBeUndefined();
  });
});

describe("subgroupRuns", () => {
  it("groups consecutive items by subgroup and keeps the order", () => {
    const item = (id: string, subgroup?: string) => ({
      id,
      label: id,
      href: `/${id}`,
      icon: Icon,
      subgroup,
    });
    const runs = subgroupRuns([
      item("a"),
      item("b"),
      item("c", "Bank"),
      item("d", "Bank"),
      item("e", "Payroll"),
    ]);
    expect(runs.map((r) => [r.subgroup, r.items.map((i) => i.id)])).toEqual([
      [undefined, ["a", "b"]],
      ["Bank", ["c", "d"]],
      ["Payroll", ["e"]],
    ]);
  });
});
