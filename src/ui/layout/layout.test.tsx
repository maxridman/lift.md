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
