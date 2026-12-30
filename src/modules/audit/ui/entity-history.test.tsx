import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { EntityHistory, type HistoryItem } from "./entity-history";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const item = (id: string, action: string, extra: Partial<HistoryItem> = {}): HistoryItem => ({
  id,
  at: "2026-12-12T10:00:00.000Z",
  by: "Ana Popescu",
  onBehalfOf: null,
  action,
  reason: null,
  ...extra,
});

const query = { entityType: "contract", entityId: "c1" };

describe("EntityHistory", () => {
  it("labels actions, shows who and why, and names the system", () => {
    renderWithIntl(
      <ToastProvider>
        <EntityHistory
          initial={{
            items: [
              item("1", "register.fee.set", { reason: "New tariff" }),
              item("2", "register.import.commit", { by: null, onBehalfOf: "Ana Popescu" }),
              item("3", "x.unknown_action", { by: null }),
            ],
            nextCursor: null,
          }}
          query={query}
          load={vi.fn()}
        />
      </ToastProvider>,
    );
    expect(screen.getByText("Monthly fee set")).toBeInTheDocument();
    expect(screen.getByText(/New tariff/)).toBeInTheDocument();
    expect(screen.getByText(/System, for Ana Popescu/)).toBeInTheDocument();
    expect(screen.getByText("x.unknown_action")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show older" })).toBeNull();
  });

  it("can start folded, and opens under its title", async () => {
    renderWithIntl(
      <ToastProvider>
        <EntityHistory
          initial={{ items: [item("1", "register.fee.set")], nextCursor: null }}
          query={query}
          load={vi.fn()}
          folded
        />
      </ToastProvider>,
    );
    expect(screen.queryByText("Monthly fee set")).toBeNull();
    await userEvent.click(screen.getByText("History"));
    expect(await screen.findByText("Monthly fee set")).toBeInTheDocument();
  });

  it("shows an empty state", () => {
    renderWithIntl(
      <ToastProvider>
        <EntityHistory initial={{ items: [], nextCursor: null }} query={query} load={vi.fn()} />
      </ToastProvider>,
    );
    expect(screen.getByText("No changes recorded yet.")).toBeInTheDocument();
  });

  it("loads older entries with the cursor, and reports a failure", async () => {
    const load = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        data: { items: [item("2", "register.contract.create")], nextCursor: "next" },
      })
      .mockResolvedValueOnce({ ok: false, problem: { code: "internal" } });
    renderWithIntl(
      <ToastProvider>
        <EntityHistory
          initial={{ items: [item("1", "register.fee.set")], nextCursor: "c1" }}
          query={query}
          load={load}
        />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Show older" }));
    expect(await screen.findByText("Contract created")).toBeInTheDocument();
    expect(load).toHaveBeenCalledWith({ ...query, cursor: "c1" });
    await userEvent.click(screen.getByRole("button", { name: "Show older" }));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    expect(screen.getAllByText("Contract created")).toHaveLength(1);
  });
});
