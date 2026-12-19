import { describe, expect, it } from "vitest";

import type { PermissionCode } from "@/platform/actor";

import {
  activeItemHref,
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

describe("activeItemHref", () => {
  const items = [
    { id: "payroll", label: "Payroll", href: "/payroll", icon: Icon },
    { id: "tenders", label: "Tenders", href: "/procurement/tenders", icon: Icon },
    {
      id: "users",
      label: "Users & Roles",
      href: "/admin/users",
      icon: Icon,
      matches: ["/admin/roles"],
    },
    {
      id: "settings",
      label: "Settings",
      href: "/admin/settings",
      icon: Icon,
      matches: ["/payroll/settings", "/procurement/tenders/settings"],
    },
  ];

  it("highlights the item whose own href or extra path matches", () => {
    expect(activeItemHref(items, "/admin/roles/new")).toBe("/admin/users");
    expect(activeItemHref(items, "/admin/settings")).toBe("/admin/settings");
    expect(activeItemHref(items, "/payroll/settings")).toBe("/admin/settings");
  });

  it("lets the longest match win over a shorter href", () => {
    expect(activeItemHref(items, "/procurement/tenders/settings")).toBe("/admin/settings");
    expect(activeItemHref(items, "/procurement/tenders/42")).toBe("/procurement/tenders");
    expect(activeItemHref(items, "/payroll/2026-11")).toBe("/payroll");
    expect(activeItemHref(items, "/elsewhere")).toBeUndefined();
  });
});

describe("openSectionId", () => {
  const link = (href: string) => ({ id: href, label: href, href, icon: Icon });
  const menu: NavGroup[] = [
    {
      id: "overview",
      label: "Overview",
      lead: true,
      items: [link("/overview"), link("/tasks"), link("/mail")],
    },
    { id: "pinned", label: "Pinned", foldable: false, items: [link("/help")] },
    { id: "servicing", label: "Servicing", items: [link("/servicing/stops")] },
    { id: "finance", label: "Finance", items: [link("/billing"), link("/bank")] },
  ];

  it("leaves every section folded on the home page and the overview", () => {
    expect(openSectionId(menu, {})).toBeUndefined();
    expect(openSectionId(menu, { activeHref: "/overview" })).toBeUndefined();
  });

  it("opens the current page's own section", () => {
    expect(openSectionId(menu, { activeHref: "/bank" })).toBe("finance");
    expect(openSectionId(menu, { activeHref: "/tasks" })).toBe("overview");
  });

  it("never picks a section that can't fold", () => {
    expect(openSectionId(menu, { activeHref: "/help" })).toBeUndefined();
    expect(openSectionId(menu, { toggle: { sectionId: "pinned", open: true } })).toBeUndefined();
  });

  it("lets a click on this page open another section or fold the current one", () => {
    expect(
      openSectionId(menu, {
        activeHref: "/bank",
        toggle: { sectionId: "servicing", open: true },
      }),
    ).toBe("servicing");
    expect(
      openSectionId(menu, { activeHref: "/bank", toggle: { sectionId: "finance", open: false } }),
    ).toBeUndefined();
    expect(
      openSectionId(menu, {
        activeHref: "/overview",
        toggle: { sectionId: "overview", open: true },
      }),
    ).toBe("overview");
  });

  it("opens the section sharing the path of a page with no menu item", () => {
    expect(openSectionId(menu, { pathname: "/servicing/visits/42" })).toBe("servicing");
    expect(openSectionId(menu, { pathname: "/" })).toBeUndefined();
    expect(openSectionId(menu, { pathname: "/elsewhere/1" })).toBeUndefined();
    // The menu item wins when the page has one.
    expect(openSectionId(menu, { activeHref: "/overview", pathname: "/overview" })).toBeUndefined();
  });

  it("ignores a click on a section that is no longer in the menu", () => {
    expect(
      openSectionId(menu, { activeHref: "/bank", toggle: { sectionId: "gone", open: true } }),
    ).toBe("finance");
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
