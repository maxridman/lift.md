import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { AssistantUse } from "../service/budget";
import { AssistantSettingsScreen } from "./assistant-settings-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/admin/assistant",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const line = { purpose: "find" as const, model: "claude-sonnet-5-6", calls: 3 };
const costs = (searchSpent: number): AssistantUse =>
  ({
    month: "2026-12",
    budgetUsd: 50,
    version: 4,
    spentMicroUsd: 1_000_000,
    lines: [],
    counts: { asked: 3, people: 1, answered: 2, notCovered: 1, failed: 0 },
    search: {
      budgetUsd: 30,
      version: 7,
      spentMicroUsd: searchSpent,
      lines: [{ ...line, costMicroUsd: searchSpent }],
    },
  }) as unknown as AssistantUse;

describe("AssistantSettingsScreen", () => {
  beforeEach(cleanup);

  const show = (searchSpent = 2_500_000) => {
    const save = vi.fn(async (_values: unknown) => ({ ok: true as const, data: null }));
    renderWithIntl(
      <ToastProvider>
        <AssistantSettingsScreen use={costs(searchSpent)} save={save} />
      </ToastProvider>,
    );
    return { save, user: userEvent.setup() };
  };
  const card = () => screen.getByRole("heading", { name: "Part Price Search" }).closest("section")!;

  it("shows the search's own spending and limit", () => {
    show();
    expect(card()).toHaveTextContent(/\$2\.50/);
    expect(card()).toHaveTextContent(/\$30/);
    expect(within(card()).queryByText(/search budget is spent/)).toBeNull();
  });

  it("says when the search budget is spent", () => {
    show(30_000_000);
    expect(within(card()).getByText(/search budget is spent/)).toBeInTheDocument();
  });

  it.each([
    ["Change Search Budget", { line: "search", monthlyBudgetUsd: 45, version: 7 }],
    ["Change Budget", { line: "assistant", monthlyBudgetUsd: 45, version: 4 }],
  ])("%s changes that budget only", async (button, sent) => {
    const { save, user } = show();
    await user.click(screen.getByRole("button", { name: button }));
    const field = await screen.findByLabelText(/Monthly Budget/i);
    await user.clear(field);
    await user.type(field, "45");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0]![0]).toEqual(sent);
  });
});
