import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { quarterEnd, quarterStart, statementCycle } from "./statement-cycle";
import { StatementCycleItem } from "./statement-cycle-item";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/register/contracts/k1",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const today = "2026-12-28";

describe("statementCycle", () => {
  it("reads the cycle in force and the next change", () => {
    const fromJanuary = [{ from: "2027-01-01", until: null }];
    const untilMarch = [{ from: "2026-10-01", until: "2027-03-31" }];
    expect(statementCycle([], today)).toEqual({ now: "month", next: null });
    expect(statementCycle(fromJanuary, today)).toEqual({
      now: "month",
      next: { cycle: "quarter", from: "2027-01" },
    });
    expect(statementCycle(fromJanuary, "2027-01-01")).toEqual({ now: "quarter", next: null });
    expect(statementCycle(untilMarch, today)).toEqual({
      now: "quarter",
      next: { cycle: "month", from: "2027-04" },
    });
    expect(statementCycle(untilMarch, "2027-04-01")).toEqual({ now: "month", next: null });
  });

  it("counts quarters across years", () => {
    expect([-1, 0, 1, 2].map((n) => quarterStart(today, n))).toEqual([
      "2026-07",
      "2026-10",
      "2027-01",
      "2027-04",
    ]);
    expect(quarterEnd("2026-10")).toBe("2026-12");
    expect(quarterEnd("2027-01")).toBe("2027-03");
  });
});

describe("StatementCycleItem", () => {
  const id = "0193f1c2-0000-7000-8000-000000000001";
  const render = (props: Partial<Parameters<typeof StatementCycleItem>[0]> = {}) =>
    renderWithIntl(
      <ToastProvider>
        <StatementCycleItem contractId={id} periods={[]} today={today} {...props} />
      </ToastProvider>,
    );

  it("offers the next quarter and saves it", async () => {
    const change = vi.fn().mockResolvedValue({ ok: true, data: undefined });
    render({ change });
    expect(screen.getByText("Every Month")).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Change" }));
    const drawer = await screen.findByRole("dialog", { name: "Statement of works" });
    expect(within(drawer).getByLabelText(/How often/)).toHaveTextContent("Once a Quarter");
    expect(within(drawer).getByLabelText(/From quarter/)).toHaveTextContent("January – March 2027");
    await user.click(within(drawer).getByRole("button", { name: "Save" }));
    expect(change).toHaveBeenCalledWith({
      contractId: id,
      cycle: "quarter",
      fromMonth: "2027-01",
    });
  });

  it("only shows the cycle and the change ahead to readers", () => {
    render({ periods: [{ from: "2027-01-01", until: null }] });
    expect(screen.getByText(/once a quarter from January 2027/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
