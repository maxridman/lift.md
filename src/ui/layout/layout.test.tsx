import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Building2, Gauge, Wallet } from "lucide-react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  navigationMockFactory,
  pathnameRef,
  routerMock,
} from "../../../tests/utils/navigation-mock";
import { renderWithIntl } from "../../../tests/utils/render";

vi.mock("@/i18n/navigation", () => navigationMockFactory());
const setTheme = vi.hoisted(() => vi.fn());
vi.mock("next-themes", () => ({ useTheme: () => ({ theme: "light", setTheme }) }));

const { AppShell } = await import("./app-shell");
const { matchNav, isTypingTarget } = await import("./global-search");
const { PageHeader } = await import("./page-header");
const { withNavSection } = await import("./shell-context");

const nav = [
  {
    id: "main",
    label: "Overview",
    items: [{ id: "dash", label: "Dashboard", href: "/", icon: Gauge }],
  },
  {
    id: "reg",
    label: "Register",
    items: [
      {
        id: "clients",
        label: "Clients",
        href: "/clients",
        icon: Building2,
        permission: "register.read" as const,
      },
    ],
  },
  {
    id: "fin",
    label: "Finance",
    items: [
      {
        id: "fin",
        label: "Receivables",
        href: "/finance",
        icon: Wallet,
        permission: "billing.receivables.read" as const,
      },
    ],
  },
];

function renderShell(
  permissions: string[] = ["register.read"],
  preferences?: import("./preferences-context").PreferencesSync,
) {
  return renderWithIntl(
    <AppShell
      preferences={preferences}
      nav={nav}
      user={{ name: "Maria Rusu", roleLabel: "Accountant" }}
      permissions={permissions}
      initialPrefs={{ v: 1, sidebarCollapsed: false, density: "comfortable" }}
      notifications={{ items: [], unreadCount: 2 }}
    >
      <p>content</p>
    </AppShell>,
  );
}

describe("AppShell", () => {
  beforeEach(() => {
    pathnameRef.current = "/clients";
    document.cookie = "ui-prefs=; Max-Age=0; Path=/";
    routerMock.push.mockReset();
  });

  it("shows only permitted nav items and marks the active one", () => {
    renderShell();
    const navEl = screen.getAllByRole("navigation", { name: "Main navigation" })[0]!;
    expect(within(navEl).getByRole("link", { name: "Clients" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(navEl).queryByText("Receivables")).not.toBeInTheDocument();
    expect(within(navEl).queryByText("Finance")).not.toBeInTheDocument();
  });

  it("collapses the sidebar and persists it in the ui-prefs cookie", async () => {
    renderShell();
    await userEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeInTheDocument();
    expect(decodeURIComponent(document.cookie)).toContain('"sidebarCollapsed":true');
  });

  it("saves shell changes per user and applies the stored theme on a new browser", async () => {
    const save = vi.fn();
    setTheme.mockReset();
    renderShell(["register.read"], {
      initial: { theme: "dark", tables: {}, views: {} },
      save,
      saveView: vi.fn(),
      deleteView: vi.fn(),
    });
    expect(setTheme).toHaveBeenCalledWith("dark");
    await userEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(save).toHaveBeenCalledWith({
      kind: "shell",
      prefs: { v: 1, sidebarCollapsed: true, density: "comfortable" },
    });
    // The cookie stays as the first-paint cache.
    expect(decodeURIComponent(document.cookie)).toContain('"sidebarCollapsed":true');
  });

  it("opens global search with Ctrl+K and navigates on Enter", async () => {
    renderShell();
    await userEvent.keyboard("{Control>}k{/Control}");
    const box = await screen.findByRole("combobox", { name: "Search" });
    await userEvent.type(box, "cli");
    expect(screen.getByRole("option", { name: /Clients/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await userEvent.keyboard("{Enter}");
    expect(routerMock.push).toHaveBeenCalledWith("/clients");
    await waitFor(() => expect(screen.queryByRole("combobox")).not.toBeInTheDocument());
  });

  it("announces unread notifications in the bell's name", () => {
    renderShell();
    expect(screen.getByRole("button", { name: "Notifications, 2 unread" })).toBeInTheDocument();
  });

  it("has a skip link to main content", () => {
    renderShell();
    expect(screen.getByRole("link", { name: "Skip to content" })).toHaveAttribute("href", "#main");
    expect(screen.getByRole("main")).toHaveTextContent("content");
  });
});

describe("foldable navigation sections", () => {
  const sections = [
    {
      id: "overview",
      label: "Overview",
      foldable: false,
      items: [{ id: "home", label: "Home", href: "/", icon: Gauge }],
    },
    {
      id: "register",
      label: "Register",
      items: [{ id: "clients", label: "Clients", href: "/clients", icon: Building2 }],
    },
    {
      id: "finance",
      label: "Finance",
      items: [
        {
          id: "months",
          label: "Billing Months",
          href: "/billing",
          icon: Wallet,
          subgroup: "Billing",
        },
        { id: "queue", label: "Review Queue", href: "/bank", icon: Wallet, subgroup: "Bank" },
      ],
    },
    {
      id: "admin",
      label: "Administration",
      items: [{ id: "users", label: "Users", href: "/admin/users", icon: Building2 }],
    },
  ];

  function renderSections(
    defaultOpenSections: string[],
    navSections?: Record<string, boolean>,
    save = vi.fn(),
  ) {
    renderWithIntl(
      <AppShell
        preferences={{
          initial: { theme: null, tables: {}, views: {} },
          save,
          saveView: vi.fn(),
          deleteView: vi.fn(),
        }}
        nav={sections}
        defaultOpenSections={defaultOpenSections}
        user={{ name: "Maria Rusu", roleLabel: "Accountant" }}
        permissions={[]}
        initialPrefs={{ v: 1, sidebarCollapsed: false, density: "comfortable", navSections }}
      >
        <p>content</p>
      </AppShell>,
    );
    return within(screen.getAllByRole("navigation", { name: "Main navigation" })[0]!);
  }

  beforeEach(() => {
    pathnameRef.current = "/clients";
    document.cookie = "ui-prefs=; Max-Age=0; Path=/";
  });

  it("opens only the current page's section at first, folds the rest", () => {
    const nav = renderSections(["finance"]);
    expect(nav.getByRole("link", { name: "Home" })).toBeVisible();
    expect(nav.queryByRole("button", { name: "Overview" })).not.toBeInTheDocument();
    expect(nav.getByRole("button", { name: "Register" })).toHaveAttribute("aria-expanded", "true");
    expect(nav.getByRole("button", { name: "Finance" })).toHaveAttribute("aria-expanded", "false");
    expect(nav.getByRole("button", { name: "Administration" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(nav.queryByRole("link", { name: "Users" })).not.toBeInTheDocument();
  });

  it("opens the department's section when the page is in no section", () => {
    pathnameRef.current = "/";
    const nav = renderSections(["finance"]);
    expect(nav.getByRole("button", { name: "Finance" })).toHaveAttribute("aria-expanded", "true");
    expect(nav.getByText("Billing")).toBeVisible();
    expect(nav.getByText("Bank")).toBeVisible();
  });

  it("closes the open section when another one opens, and remembers the choice", async () => {
    const save = vi.fn();
    const nav = renderSections([], undefined, save);
    expect(nav.getByRole("link", { name: "Clients" })).toBeVisible();
    await userEvent.click(nav.getByRole("button", { name: "Administration" }));
    expect(nav.getByRole("link", { name: "Users" })).toBeVisible();
    expect(nav.getByRole("button", { name: "Register" })).toHaveAttribute("aria-expanded", "false");
    expect(nav.queryByRole("link", { name: "Clients" })).not.toBeInTheDocument();
    await userEvent.click(nav.getByRole("button", { name: "Finance" }));
    expect(nav.getByRole("button", { name: "Administration" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(nav.getByRole("link", { name: "Billing Months" })).toBeVisible();
    // Folding the open section leaves every section folded.
    await userEvent.click(nav.getByRole("button", { name: "Finance" }));
    expect(nav.getByRole("button", { name: "Finance" })).toHaveAttribute("aria-expanded", "false");
    expect(nav.getByRole("button", { name: "Register" })).toHaveAttribute("aria-expanded", "false");
    expect(save).toHaveBeenLastCalledWith({
      kind: "shell",
      prefs: {
        v: 1,
        sidebarCollapsed: false,
        density: "comfortable",
        navSections: { admin: true, finance: false },
      },
    });
  });

  it("keeps a folded section's links out of reach while it animates shut", async () => {
    const nav = renderSections([]);
    const panel = document.getElementById(
      nav.getByRole("button", { name: "Finance" }).getAttribute("aria-controls")!,
    )!;
    expect(panel).toHaveAttribute("inert");
    expect(panel).toHaveAttribute("aria-hidden", "true");
    await userEvent.click(nav.getByRole("button", { name: "Finance" }));
    expect(panel).not.toHaveAttribute("inert");
    expect(panel).not.toHaveAttribute("aria-hidden");
  });

  it("keeps both of two changes made before a re-render", async () => {
    const { ShellProvider, useShell } = await import("./shell-context");
    let shell: ReturnType<typeof useShell> | undefined;
    function Probe() {
      shell = useShell();
      return null;
    }
    renderWithIntl(
      <ShellProvider
        initialPrefs={{ v: 1, sidebarCollapsed: false, density: "comfortable" }}
        permissions={[]}
      >
        <Probe />
      </ShellProvider>,
    );
    const { act } = await import("@testing-library/react");
    act(() => {
      shell!.setNavSectionOpen("finance", false);
      shell!.setNavSectionOpen("admin", true);
      shell!.setSidebarCollapsed(true);
    });
    expect(shell!.prefs).toEqual({
      v: 1,
      sidebarCollapsed: true,
      density: "comfortable",
      navSections: { finance: false, admin: true },
    });
  });

  it("follows the stored choice over the defaults", () => {
    const nav = renderSections(["finance"], { finance: false, register: false });
    expect(nav.getByRole("button", { name: "Finance" })).toHaveAttribute("aria-expanded", "false");
    expect(nav.getByRole("button", { name: "Register" })).toHaveAttribute("aria-expanded", "false");
  });

  it("shows the section that can't fold as plain links, without a heading", () => {
    const nav = renderSections([]);
    expect(nav.getByRole("link", { name: "Home" })).toBeVisible();
    expect(nav.queryByText("Overview")).not.toBeInTheDocument();
  });

  it("shows a section's pages with their icons, on a line under the section", () => {
    pathnameRef.current = "/";
    const nav = renderSections(["finance"]);
    const billing = nav.getByRole("link", { name: "Billing Months" });
    expect(billing.querySelector("svg")).not.toBeNull();
    expect(billing.closest("[data-slot='nav-tree']")).not.toBeNull();
    // Top-level links keep their icon and sit outside the line.
    const home = nav.getByRole("link", { name: "Home" });
    expect(home.querySelector("svg")).not.toBeNull();
    expect(home.closest("[data-slot='nav-tree']")).toBeNull();
  });

  it("puts the collapse button at the top, before the menu", () => {
    renderSections([]);
    const toggle = screen.getByRole("button", { name: "Collapse sidebar" });
    const navEl = screen.getAllByRole("navigation", { name: "Main navigation" })[0]!;
    expect(toggle.compareDocumentPosition(navEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("docked to icons, shows one icon per section with its items in a flyout", async () => {
    renderWithIntl(
      <AppShell
        nav={sections}
        user={{ name: "Maria Rusu", roleLabel: "Accountant" }}
        permissions={[]}
        initialPrefs={{
          v: 1,
          sidebarCollapsed: true,
          density: "comfortable",
          navSections: { admin: false },
        }}
      >
        <p>content</p>
      </AppShell>,
    );
    const nav = within(screen.getAllByRole("navigation", { name: "Main navigation" })[0]!);
    // The expand button stays in the logo's row and takes its place.
    const docked = screen.getAllByRole("complementary")[0] ?? document.body;
    expect(within(docked).getByRole("button", { name: "Expand sidebar" })).toBeInTheDocument();
    expect(within(docked).queryByRole("link", { name: /, Home$/ })).not.toBeInTheDocument();
    // The section that can't fold keeps its own icon links.
    expect(nav.getByRole("link", { name: "Home" })).toBeInTheDocument();
    // Each foldable section is one button; its items wait in the flyout.
    expect(nav.getByRole("button", { name: "Register" })).toHaveAttribute("data-active", "true");
    expect(nav.getByRole("button", { name: "Finance" })).not.toHaveAttribute("data-active");
    expect(nav.queryByRole("link", { name: "Users" })).not.toBeInTheDocument();
    expect(nav.queryByRole("link", { name: "Billing Months" })).not.toBeInTheDocument();

    await userEvent.click(nav.getByRole("button", { name: "Finance" }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByText("Finance")).toBeInTheDocument();
    expect(within(menu).getByText("Billing")).toBeInTheDocument();
    expect(within(menu).getByText("Bank")).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Billing Months" })).toHaveAttribute(
      "href",
      "/billing",
    );
  });
});

describe("withNavSection", () => {
  it("moves the newest choice last and drops the oldest past the cap", () => {
    expect(withNavSection({ a: true, b: false }, "a", false)).toEqual({ b: false, a: false });
    const full = Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`s${i}`, true]));
    const next = withNavSection(full, "new", false);
    expect(Object.keys(next)).toHaveLength(16);
    expect(next).not.toHaveProperty("s0");
    expect(next.new).toBe(false);
  });
});

describe("search helpers", () => {
  const flat = [
    { id: "a", label: "Clients", href: "/clients", group: "Register", icon: Building2 },
    { id: "b", label: "Elevators", href: "/elevators", group: "Register", icon: Building2 },
  ];
  it("matchNav filters case-insensitively and returns all for an empty query", () => {
    expect(matchNav(flat, "ELEV").map((r) => r.href)).toEqual(["/elevators"]);
    expect(matchNav(flat, "  ")).toHaveLength(2);
  });
  it("isTypingTarget ignores shortcuts in inputs", () => {
    expect(isTypingTarget(document.createElement("input"))).toBe(true);
    expect(isTypingTarget(document.createElement("div"))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe("PageHeader", () => {
  it("renders an h1, breadcrumbs and actions", () => {
    renderWithIntl(
      <PageHeader
        title="Clients"
        breadcrumbs={[{ label: "Register", href: "/register" }, { label: "Clients" }]}
        actions={<button type="button">New client</button>}
      />,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Clients" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Breadcrumbs" })).toHaveTextContent("Register");
    expect(screen.getByText("Clients", { selector: "[aria-current=page]" })).toBeInTheDocument();
  });
});
