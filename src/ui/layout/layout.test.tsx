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

  it("keeps theme, language and density on one row each, with the choices beside it", async () => {
    setTheme.mockReset();
    renderShell();
    await userEvent.click(screen.getByRole("button", { name: /user menu$/ }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).queryByRole("menuitemradio")).not.toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: /^Theme\s*Light$/ })).toBeInTheDocument();
    expect(
      within(menu).getByRole("menuitem", { name: /^Language\s*English$/ }),
    ).toBeInTheDocument();
    expect(
      within(menu).getByRole("menuitem", { name: /^Table density\s*Comfortable$/ }),
    ).toBeInTheDocument();
    await userEvent.click(within(menu).getByRole("menuitem", { name: /^Theme/ }));
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "Dark" }));
    expect(setTheme).toHaveBeenCalledWith("dark");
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

  it("opens a notice, marking it, and links to all notifications (Max 2026-12-19)", async () => {
    const onOpen = vi.fn();
    renderWithIntl(
      <AppShell
        nav={nav}
        user={{ name: "Maria Rusu", roleLabel: "Accountant" }}
        permissions={["register.read"]}
        initialPrefs={{ v: 1, sidebarCollapsed: false, density: "comfortable" }}
        notifications={{
          items: [{ id: "n1", title: "Task given", time: "now", href: "/tasks", unread: true }],
          unreadCount: 1,
          onOpen,
          allHref: "/notifications",
        }}
      >
        <p>content</p>
      </AppShell>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Notifications, 1 unread" }));
    expect(screen.getByRole("link", { name: "All notifications" })).toHaveAttribute(
      "href",
      "/notifications",
    );
    await userEvent.click(screen.getByRole("link", { name: /Task given/ }));
    expect(onOpen).toHaveBeenCalledWith("n1");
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
      lead: true,
      items: [
        { id: "home", label: "Home", href: "/", icon: Gauge },
        { id: "tasks", label: "Tasks", href: "/tasks", icon: Gauge },
        { id: "mail", label: "Mail", href: "/mail", icon: Gauge },
      ],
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

  function renderSections(navSections?: Record<string, boolean>, save = vi.fn()) {
    renderWithIntl(
      <AppShell
        preferences={{
          initial: { theme: null, tables: {}, views: {} },
          save,
          saveView: vi.fn(),
          deleteView: vi.fn(),
        }}
        nav={sections}
        user={{ name: "Maria Rusu", roleLabel: "Accountant" }}
        permissions={[]}
        initialPrefs={{ v: 1, sidebarCollapsed: false, density: "comfortable", navSections }}
      >
        <p>content</p>
      </AppShell>,
    );
    return within(screen.getAllByRole("navigation", { name: "Main navigation" })[0]!);
  }

  const overviewToggle = (nav: ReturnType<typeof renderSections>) =>
    nav.getByRole("button", { name: "Show or hide Overview pages" });

  beforeEach(() => {
    pathnameRef.current = "/clients";
    document.cookie = "ui-prefs=; Max-Age=0; Path=/";
  });

  it("opens only the current page's section, folds the rest", () => {
    const nav = renderSections();
    expect(nav.getByRole("link", { name: "Home" })).toBeVisible();
    expect(overviewToggle(nav)).toHaveAttribute("aria-expanded", "false");
    expect(nav.queryByRole("link", { name: "Tasks" })).not.toBeInTheDocument();
    expect(nav.getByRole("button", { name: "Register" })).toHaveAttribute("aria-expanded", "true");
    expect(nav.getByRole("button", { name: "Finance" })).toHaveAttribute("aria-expanded", "false");
    expect(nav.getByRole("button", { name: "Administration" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(nav.queryByRole("link", { name: "Users" })).not.toBeInTheDocument();
  });

  it("keeps every section folded on the home page, whatever was opened before", () => {
    pathnameRef.current = "/";
    // Choices saved by the older menu no longer open anything.
    const nav = renderSections({ finance: true });
    for (const name of ["Register", "Finance", "Administration"])
      expect(nav.getByRole("button", { name })).toHaveAttribute("aria-expanded", "false");
    expect(overviewToggle(nav)).toHaveAttribute("aria-expanded", "false");
    expect(nav.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
  });

  it("puts Tasks and Mail under the Overview row, open on their own pages", async () => {
    pathnameRef.current = "/tasks";
    const nav = renderSections();
    expect(overviewToggle(nav)).toHaveAttribute("aria-expanded", "true");
    const tasks = nav.getByRole("link", { name: "Tasks" });
    expect(tasks).toHaveAttribute("aria-current", "page");
    expect(tasks.closest("[data-slot='nav-tree']")).not.toBeNull();
    // The Overview row is still a link of its own, outside the folding list.
    expect(nav.getByRole("link", { name: "Home" }).closest("[data-slot='nav-tree']")).toBeNull();
    await userEvent.click(overviewToggle(nav));
    expect(overviewToggle(nav)).toHaveAttribute("aria-expanded", "false");
    expect(nav.queryByRole("link", { name: "Mail" })).not.toBeInTheDocument();
  });

  it("forgets a click once the user moves to another page", async () => {
    const shell = (
      <AppShell
        nav={sections}
        user={{ name: "Maria Rusu", roleLabel: "Accountant" }}
        permissions={[]}
        initialPrefs={{ v: 1, sidebarCollapsed: false, density: "comfortable" }}
      >
        <p>content</p>
      </AppShell>
    );
    const { rerender } = renderWithIntl(shell);
    const nav = within(screen.getAllByRole("navigation", { name: "Main navigation" })[0]!);
    await userEvent.click(nav.getByRole("button", { name: "Register" }));
    expect(nav.getByRole("button", { name: "Register" })).toHaveAttribute("aria-expanded", "false");
    pathnameRef.current = "/billing";
    rerender(shell);
    expect(nav.getByRole("button", { name: "Finance" })).toHaveAttribute("aria-expanded", "true");
    // Back on Clients: the page's own section is open again, not the old fold.
    pathnameRef.current = "/clients";
    rerender(shell);
    expect(nav.getByRole("button", { name: "Register" })).toHaveAttribute("aria-expanded", "true");
  });

  it("closes the open section when another one opens, without saving it", async () => {
    const save = vi.fn();
    const nav = renderSections(undefined, save);
    expect(nav.getByRole("link", { name: "Clients" })).toBeVisible();
    await userEvent.click(nav.getByRole("button", { name: "Administration" }));
    expect(nav.getByRole("link", { name: "Users" })).toBeVisible();
    expect(nav.getByRole("button", { name: "Register" })).toHaveAttribute("aria-expanded", "false");
    expect(nav.queryByRole("link", { name: "Clients" })).not.toBeInTheDocument();
    await userEvent.click(overviewToggle(nav));
    expect(nav.getByRole("button", { name: "Administration" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(nav.getByRole("link", { name: "Tasks" })).toBeVisible();
    await userEvent.click(nav.getByRole("button", { name: "Finance" }));
    expect(nav.getByRole("link", { name: "Billing Months" })).toBeVisible();
    // Folding the open section leaves every section folded.
    await userEvent.click(nav.getByRole("button", { name: "Finance" }));
    expect(nav.getByRole("button", { name: "Finance" })).toHaveAttribute("aria-expanded", "false");
    expect(nav.getByRole("button", { name: "Register" })).toHaveAttribute("aria-expanded", "false");
    expect(save).not.toHaveBeenCalledWith(expect.objectContaining({ kind: "shell" }));
  });

  it("keeps a folded section's links out of reach while it animates shut", async () => {
    const nav = renderSections();
    const panel = document.getElementById(
      nav.getByRole("button", { name: "Finance" }).getAttribute("aria-controls")!,
    )!;
    expect(panel).toHaveAttribute("inert");
    expect(panel).toHaveAttribute("aria-hidden", "true");
    await userEvent.click(nav.getByRole("button", { name: "Finance" }));
    expect(panel).not.toHaveAttribute("inert");
    expect(panel).not.toHaveAttribute("aria-hidden");
  });

  it("shows a section's pages with their icons, on a line under the section", async () => {
    const nav = renderSections();
    await userEvent.click(nav.getByRole("button", { name: "Finance" }));
    const billing = nav.getByRole("link", { name: "Billing Months" });
    expect(billing.querySelector("svg")).not.toBeNull();
    expect(billing.closest("[data-slot='nav-tree']")).not.toBeNull();
    const home = nav.getByRole("link", { name: "Home" });
    expect(home.querySelector("svg")).not.toBeNull();
  });

  it("puts the collapse button at the top, before the menu", () => {
    renderSections();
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
    // Overview is one icon too, with Home and its pages in the flyout.
    expect(nav.getByRole("button", { name: "Overview" })).toBeInTheDocument();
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
