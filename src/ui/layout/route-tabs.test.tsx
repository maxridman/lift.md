import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { navigationMockFactory, pathnameRef } from "../../../tests/utils/navigation-mock";
import { renderWithIntl } from "../../../tests/utils/render";

vi.mock("@/i18n/navigation", () => navigationMockFactory());

const { RouteTabs } = await import("./route-tabs");

const tabs = [
  { href: "/admin/telegram", label: "Telegram Groups" },
  { href: "/admin/telegram/users", label: "Telegram Users" },
];

describe("RouteTabs", () => {
  it("renders a link per page and marks only the most specific match as current", () => {
    pathnameRef.current = "/admin/telegram/users";
    renderWithIntl(<RouteTabs tabs={tabs} label="Telegram pages" />);
    const nav = screen.getByRole("navigation", { name: "Telegram pages" });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Telegram Users" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Telegram Groups" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("renders nothing when the user may open only one of the pages", () => {
    pathnameRef.current = "/admin/telegram";
    renderWithIntl(<RouteTabs tabs={tabs.slice(0, 1)} label="Telegram pages" />);
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });
});
