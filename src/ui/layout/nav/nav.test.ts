import { describe, expect, it } from "vitest";

import type { PermissionCode } from "@/platform/actor";

import { activeNavHref, filterNav, flattenNav, isActiveHref, type NavGroup } from "./nav";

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
