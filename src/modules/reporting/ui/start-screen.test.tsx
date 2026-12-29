import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { StartScreen, type StartScreenProps } from "./start-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const ok = () => vi.fn(async () => ({ ok: true as const, data: undefined }));

function setup(over: Partial<StartScreenProps> = {}) {
  const saveLayout = ok();
  const request = ok();
  renderWithIntl(
    <ToastProvider>
      <StartScreen
        greeting="morning"
        date="Tuesday 29 December 2026"
        role={{ code: "accounting", label: "Accounting" }}
        blocks={{
          news: <p>news here</p>,
          tasks: <button type="button">a task</button>,
          today: <p>today here</p>,
          topDebtors: <p>debtors here</p>,
          accounting: <p>books here</p>,
        }}
        audience="accounting"
        stored={null}
        saveLayout={saveLayout}
        refresh={{
          asOf: "2026-12-29T00:30:00Z",
          lastFailedAt: null,
          now: "2026-12-29T08:00:00Z",
          request,
        }}
        {...over}
      />
    </ToastProvider>,
  );
  return { saveLayout, request, user: userEvent.setup() };
}
const shown = () =>
  [...document.querySelectorAll("[data-block]")].map((b) => b.getAttribute("data-block"));
const button = (name: RegExp | string) => screen.getByRole("button", { name });

describe("StartScreen", () => {
  it("greets, names the role and shows the audience's blocks", () => {
    setup();
    expect(screen.getByRole("heading", { level: 1, name: "Good Morning!" })).toBeInTheDocument();
    expect(screen.getByTestId("signed-in-role")).toHaveAttribute("data-role", "accounting");
    expect(shown()).toEqual(["news", "tasks", "today", "topDebtors"]);
    expect(screen.queryByText("books here")).toBeNull();
  });

  it("hides, brings back and moves blocks, and saves them for the person", async () => {
    const { user, saveLayout } = setup();
    await user.click(button("Customize"));
    await user.click(button("Hide: What's New"));
    expect(shown()).toEqual(["tasks", "today", "topDebtors"]);
    // The pressed button is gone: the focus is on the hidden blocks, not lost.
    const hidden = screen.getByRole("group", { name: "Hidden Blocks" });
    expect(hidden).toHaveFocus();
    await user.click(within(hidden).getByRole("button", { name: "Accounting: show" }));
    await user.click(button("Move earlier: Accounting"));
    expect(button("Move earlier: Accounting")).toHaveFocus();
    await user.click(button("Move later: My Tasks"));
    // Moving down takes the block out of the page for a moment: the focus comes back.
    await waitFor(() => expect(button("Move later: My Tasks")).toHaveFocus());
    expect(shown()).toEqual(["today", "tasks", "accounting", "topDebtors"]);
    expect(saveLayout).not.toHaveBeenCalled();

    await user.click(button("Done"));
    expect(saveLayout).toHaveBeenCalledExactlyOnceWith({
      layout: { v: 1, order: ["today", "tasks", "accounting", "topDebtors"], hidden: ["news"] },
    });
    await waitFor(() => expect(button("Customize")).toHaveFocus());
    expect(shown()).toEqual(["today", "tasks", "accounting", "topDebtors"]);
  });

  it("goes back to how it was, storing nothing", async () => {
    const { user, saveLayout } = setup({
      stored: { v: 1, order: ["accounting"], hidden: ["news", "tasks", "today", "topDebtors"] },
    });
    expect(shown()).toEqual(["accounting"]);
    await user.click(button("Customize"));
    await user.click(button("As It Was"));
    expect(button("As It Was")).toBeDisabled();
    await user.click(button("Done"));
    expect(saveLayout).toHaveBeenCalledExactlyOnceWith({ layout: null });
    await waitFor(() => expect(shown()).toEqual(["news", "tasks", "today", "topDebtors"]));
  });

  it("forgets the changes on Cancel, and keeps them when saving fails", async () => {
    const saveLayout = vi.fn(async () => ({
      ok: false as const,
      problem: { type: "about:blank", title: "x", status: 500, code: "internal" },
    }));
    const { user } = setup({ saveLayout: saveLayout as never });
    await user.click(button("Customize"));
    await user.click(button("Hide: Today"));
    await user.click(button("Done"));
    await waitFor(() => expect(button("Done")).toBeEnabled());
    expect(shown()).toEqual(["news", "tasks", "topDebtors"]);
    await user.click(button("Cancel"));
    expect(shown()).toEqual(["news", "tasks", "today", "topDebtors"]);
  });

  it("does not press things inside a block while customizing", async () => {
    const { user } = setup();
    expect(button("a task").closest("[inert]")).toBeNull();
    await user.click(button("Customize"));
    expect(screen.getByText("a task").closest("[inert]")).not.toBeNull();
    // The first can't go earlier, nor the last later.
    expect(button("Move earlier: What's New")).toHaveAttribute("aria-disabled", "true");
    await user.click(button("Move earlier: What's New"));
    await user.click(button("Move later: Main Debtors"));
    expect(shown()).toEqual(["news", "tasks", "today", "topDebtors"]);
  });

  it("warns when the figures are more than a day old or the last refresh failed", () => {
    const at = (asOf: string | null, lastFailedAt: string | null) => {
      cleanup();
      setup({ refresh: { asOf, lastFailedAt, now: "2026-12-29T08:00:00Z" } });
      return screen.queryByText("The figures may be out of date");
    };
    expect(at("2026-12-27T00:30:00Z", null)).toBeInTheDocument();
    expect(at("2026-12-29T00:30:00Z", "2026-12-29T02:30:00Z")).toBeInTheDocument();
    expect(screen.getByText(/The last refresh failed/)).toBeInTheDocument();
    expect(at(null, null)).toBeInTheDocument();
    expect(at("2026-12-29T00:30:00Z", null)).toBeNull();
  });

  it("offers Refresh Now only with the permission, and says nothing without refreshed figures", async () => {
    const { user, request } = setup();
    await user.click(button("Refresh Now"));
    expect(request).toHaveBeenCalledTimes(1);
    cleanup();
    setup({ refresh: undefined });
    expect(screen.queryByRole("button", { name: "Refresh Now" })).toBeNull();
    expect(screen.queryByText(/Figures as of|not been computed/)).toBeNull();
  });
});
