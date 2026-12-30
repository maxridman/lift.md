import { act, fireEvent, screen } from "@testing-library/react";
import { Building2, Gauge } from "lucide-react";
import { startTransition } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { navigationMockFactory, pathnameRef } from "../../../../tests/utils/navigation-mock";
import { renderWithIntl } from "../../../../tests/utils/render";
import { announceNavigation, type NavigationKind } from "@/platform/navigation-signal";

vi.mock("@/i18n/navigation", () => navigationMockFactory());
vi.mock("next-themes", () => ({ useTheme: () => ({ theme: "light", setTheme: vi.fn() }) }));

const { AppShell } = await import("../app-shell");

const nav = [
  {
    id: "main",
    label: "Overview",
    foldable: false,
    items: [
      { id: "dash", label: "Dashboard", href: "/", icon: Gauge },
      { id: "clients", label: "Clients", href: "/clients", icon: Building2 },
    ],
  },
];

function shell(collapsed = false) {
  return renderWithIntl(
    <AppShell
      nav={nav}
      user={{ name: "Ana", roleLabel: "Accountant" }}
      permissions={[]}
      initialPrefs={{ v: 1, sidebarCollapsed: collapsed, density: "comfortable" }}
    >
      <p>Old page</p>
    </AppShell>,
  );
}

/** A page change as the router makes it: announced inside a transition that ends with the page. */
async function navigate(href: string, kind: NavigationKind = "push") {
  let show = () => {};
  const page = new Promise<void>((resolve) => {
    show = resolve;
  });
  await act(async () => {
    startTransition(async () => {
      announceNavigation(href, kind);
      await page;
    });
  });
  return () => act(async () => show());
}

const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
const slot = (name: string) => document.querySelector(`[data-slot="${name}"]`);

describe("a page that is loading", () => {
  beforeEach(() => {
    pathnameRef.current = "/";
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("shows nothing for a page that opens at once", async () => {
    shell();
    const finish = await navigate("/en/clients");
    await wait(299);
    expect(slot("navigation-bar")).toBeNull();
    await finish();
    await wait(20_000);
    expect(slot("navigation-bar")).toBeNull();
    expect(slot("navigation-window")).toBeNull();
  });

  it("shows the bar and a spinner on the menu item, then the window by the page's name", async () => {
    shell();
    const finish = await navigate("/en/clients");
    await wait(300);
    expect(slot("navigation-bar")).not.toBeNull();
    expect(
      screen.getByRole("link", { name: "Clients" }).querySelector('[data-slot="spinner"]'),
    ).not.toBeNull();
    expect(slot("navigation-window")).toBeNull();

    await wait(1_700);
    expect(slot("navigation-window")).toHaveTextContent("Opening “Clients”");
    expect(screen.queryByRole("button", { name: "Try Again" })).toBeNull();
    await wait(3_000);
    expect(slot("navigation-window")).toHaveTextContent("a little longer than usual");

    await finish();
    expect(slot("navigation-bar")).toBeNull();
    expect(slot("navigation-window")).toBeNull();
    expect(slot("spinner")).toBeNull();
  });

  it("spins in place of the icon when the menu is folded", async () => {
    shell(true);
    await navigate("/en/clients");
    await wait(300);
    expect(
      screen.getByRole("link", { name: "Clients" }).querySelector('[data-slot="spinner"]'),
    ).not.toBeNull();
  });

  it("names no page that is not in the menu", async () => {
    shell();
    await navigate("/en/clients/42");
    await wait(2_000);
    expect(slot("navigation-window")).toHaveTextContent("Loading the page");
  });

  it("offers to stay after 10 s, which hands the current address back to the router", async () => {
    shell();
    await navigate("/en/clients");
    await wait(10_000);
    expect(slot("navigation-window")).toHaveTextContent("The server is answering slowly");
    const replaceState = vi.spyOn(window.history, "replaceState");
    fireEvent.click(screen.getByRole("button", { name: "Stay Here" }));
    expect(replaceState).toHaveBeenCalledWith(null, "", window.location.href);
  });

  it("offers no staying after Back, whose address has already changed", async () => {
    shell();
    await navigate("/en/clients", "traverse");
    await wait(10_000);
    expect(screen.getByRole("button", { name: "Try Again" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Stay Here" })).toBeNull();
  });

  it("keeps a search on the same page uncovered until it is late", async () => {
    pathnameRef.current = "/clients";
    shell();
    await navigate("/en/clients?q=lift", "replace");
    await wait(5_000);
    expect(slot("navigation-bar")).not.toBeNull();
    expect(slot("navigation-window")).toBeNull();
    expect(slot("spinner")).toBeNull();
    await wait(5_000);
    expect(slot("navigation-window")).not.toBeNull();
  });

  it("starts counting again for a newer click", async () => {
    shell();
    await navigate("/en/clients");
    await wait(1_900);
    await navigate("/en/clients/7");
    await wait(200);
    expect(slot("navigation-window")).toBeNull();
    expect(slot("navigation-bar")).toBeNull();
    await wait(1_800);
    expect(slot("navigation-window")).toHaveTextContent("Loading the page");
  });
});
