import { describe, expect, it } from "vitest";

import type { PermissionCode } from "@/platform/actor";

import {
  activeNavHref,
  activeSectionId,
  filterNav,
  flattenNav,
  isActiveHref,
  openSectionId,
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

describe("openSectionId", () => {
  const section = (id: string, foldable?: boolean): NavGroup => ({
    id,
    label: id,
    items: [],
    foldable,
  });
  const menu = [
    section("overview", false),
    section("register"),
    section("finance"),
    section("admin"),
  ];

  it("never picks a section that can't fold", () => {
    expect(openSectionId(menu, { stored: { overview: true }, defaults: [] })).toBeUndefined();
  });

  it("before any choice, opens the current page's section, else the department's", () => {
    expect(openSectionId(menu, { defaults: ["finance"], activeSection: "register" })).toBe(
      "register",
    );
    expect(openSectionId(menu, { defaults: ["finance"] })).toBe("finance");
    expect(openSectionId(menu, { defaults: [] })).toBeUndefined();
  });

  it("keeps only the section opened last, even if older choices left others open", () => {
    expect(
      openSectionId(menu, {
        stored: { finance: true, register: true, admin: true },
        defaults: ["finance"],
        activeSection: "register",
      }),
    ).toBe("admin");
  });

  it("leaves everything folded when the last choice was to fold", () => {
    expect(
      openSectionId(menu, {
        stored: { admin: true, finance: false },
        defaults: ["finance"],
        activeSection: "register",
      }),
    ).toBeUndefined();
  });

  it("ignores stored ids that are no longer in the menu", () => {
    expect(openSectionId(menu, { stored: { admin: true, gone: true }, defaults: [] })).toBe(
      "admin",
    );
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
