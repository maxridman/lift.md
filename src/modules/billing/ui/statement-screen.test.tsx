import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { routerMock } from "../../../../tests/utils/navigation-mock";
import { renderWithIntl } from "../../../../tests/utils/render";
import type { StatementDetail, StatementLineView } from "../service/statements";
import { StatementScreen } from "./statement-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/billing/statements/s1",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const id = (n: number) => `0193f1c2-0000-7000-8000-00000000000${n}`;
const line = (over: Partial<StatementLineView> = {}): StatementLineView => ({
  id: "l1",
  lineNo: 1,
  kind: "service_fee",
  sourceId: id(2),
  elevatorId: id(3),
  elevatorCode: "L10001",
  description: "Deservirea ascensorului",
  quantity: "1.000",
  unit: "lună",
  unitPriceBani: 100_000n,
  netBani: 100_000n,
  vatTreatment: "exempt",
  vatRateBp: 0,
  vatBani: 0n,
  totalBani: 100_000n,
  idleDays: 0,
  billableDays: 31,
  daysInMonth: 31,
  monthlyFeeBani: 100_000n,
  months: null,
  computedBani: null,
  ...over,
});
const statement = (status: string, lines: StatementLineView[]): StatementDetail => ({
  id: id(1),
  contractId: id(4),
  clientId: id(5),
  address: "str. Test 5, Chișinău",
  severalAddresses: false,
  replacedByAddress: false,
  milestoneId: null,
  month: "2026-12",
  quarterly: false,
  number: null,
  needsRegeneration: false,
  inputsStale: false,
  contractNumber: "306",
  current: {
    id: id(6),
    versionNo: 1,
    status,
    netBani: 100_000n,
    vatBani: 0n,
    totalBani: 100_000n,
    warnings: [],
    issueDate: null,
    dueDate: null,
    pdfFileId: null,
  },
  versions: [],
  lines,
});

const action = () => vi.fn().mockResolvedValue({ ok: true, data: {} });

function renderStatement(
  detail: StatementDetail,
  props: Partial<Parameters<typeof StatementScreen>[0]> = {},
) {
  return renderWithIntl(
    <ToastProvider>
      <StatementScreen
        statement={detail}
        clientName="Alpha SRL"
        clientHref={null}
        contractHref={null}
        {...props}
      />
    </ToastProvider>,
  );
}

describe("StatementScreen PDF", () => {
  it("is looked for by itself after approval, until it is there", () => {
    vi.useFakeTimers();
    try {
      routerMock.refresh.mockClear();
      const drawn = (status: string, pdfFileId: string | null) => {
        const detail = statement(status, [line()]);
        const { unmount } = renderStatement({
          ...detail,
          current: { ...detail.current, pdfFileId },
        });
        act(() => vi.advanceTimersByTime(2_500));
        unmount();
        return routerMock.refresh.mock.calls.length;
      };
      expect(drawn("draft", null)).toBe(0);
      expect(drawn("approved", id(9))).toBe(0);
      expect(drawn("approved", null)).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("StatementScreen amounts and drafts (ADR-104)", () => {
  let changeAmount: ReturnType<typeof action>;
  let resetAmount: ReturnType<typeof action>;
  beforeEach(() => {
    changeAmount = action();
    resetAmount = action();
  });

  it("changes a line's amount for this month only", async () => {
    renderStatement(statement("draft", [line()]), { changeAmount, resetAmount, canSetFee: true });
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Change amount, L10001" })[0]!);
    const drawer = await screen.findByRole("dialog", { name: "Change the amount" });
    expect(within(drawer).getByText(/Only this statement changes/)).toBeInTheDocument();
    await user.type(within(drawer).getByLabelText(/New amount/), "900");
    await user.type(within(drawer).getByLabelText(/Reason/), "agreed discount");
    await user.click(within(drawer).getByRole("button", { name: "Save" }));
    expect(changeAmount).toHaveBeenCalledWith({
      statementId: id(1),
      contractUnitId: id(2),
      scope: "month",
      amountBani: 90_000n,
      reason: "agreed discount",
    });
  });

  it("shows a quarter's months and takes one amount for the whole quarter (ADR-113)", async () => {
    const months = [
      { month: "2027-01", billableDays: 31, daysInMonth: 31, netBani: 100_000n },
      { month: "2027-02", billableDays: 14, daysInMonth: 28, netBani: 50_000n },
      { month: "2027-03", billableDays: 31, daysInMonth: 31, netBani: 100_000n },
    ];
    renderStatement(
      { ...statement("draft", [line({ months })]), month: "2027-03", quarterly: true },
      { changeAmount, resetAmount, canSetFee: true },
    );
    expect(
      screen.getByRole("heading", { name: "Statement 306, January – March 2027" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/February 2027: 14 of 28/).length).toBeGreaterThan(0);
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Change amount, L10001" })[0]!);
    const drawer = await screen.findByRole("dialog", { name: "Change the amount" });
    expect(within(drawer).queryByText("Applies to")).not.toBeInTheDocument();
    expect(within(drawer).getByText(/stands for the whole quarter/)).toBeInTheDocument();
    await user.type(within(drawer).getByLabelText(/New amount/), "2400");
    await user.type(within(drawer).getByLabelText(/Reason/), "agreed discount");
    await user.click(within(drawer).getByRole("button", { name: "Save" }));
    expect(changeAmount).toHaveBeenCalledWith(
      expect.objectContaining({ scope: "month", amountBani: 240_000n }),
    );
  });

  it("shows the computed amount of a line set by hand and offers going back to it", async () => {
    renderStatement(
      statement("draft", [line({ unitPriceBani: 90_000n, computedBani: 100_000n })]),
      {
        changeAmount,
        resetAmount,
      },
    );
    expect(screen.getAllByText("Manual").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/computed:/).length).toBeGreaterThan(0);
    const user = userEvent.setup();
    await user.click(
      screen.getAllByRole("button", { name: "Back to the computed amount, L10001" })[0]!,
    );
    const dialog = await screen.findByRole("dialog", { name: "Go back to the computed amount?" });
    await user.type(within(dialog).getByRole("textbox"), "typed by mistake");
    await user.click(within(dialog).getByRole("button", { name: "Use computed amount" }));
    expect(resetAmount).toHaveBeenCalledWith({
      statementId: id(1),
      contractUnitId: id(2),
      reason: "typed by mistake",
    });
  });

  it("offers neither on an approved statement nor without the permission", () => {
    const { unmount } = renderStatement(statement("approved", [line({ computedBani: 1n })]), {
      changeAmount,
      resetAmount,
      discard: action(),
    });
    expect(screen.queryByRole("button", { name: /Change amount/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Back to the computed/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete draft" })).toBeNull();
    unmount();
    renderStatement(statement("draft", [line()]));
    expect(screen.queryByRole("button", { name: /Change amount/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete draft" })).toBeNull();
  });
});

describe("StatementScreen split by address (ADR-115)", () => {
  const whole = (status: string): StatementDetail => ({
    ...statement(status, [line()]),
    address: null,
    severalAddresses: true,
  });

  it("splits an approved act over several addresses, with a reason", async () => {
    const split = action();
    renderStatement(whole("approved"), { split });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Split by address" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox"), "one act per address");
    await user.click(within(dialog).getByRole("button", { name: "Split" }));
    expect(split).toHaveBeenCalledWith({
      statementId: id(1),
      reason: "one act per address",
    });
  });

  it("is not offered for a draft, a single address, a sent act or without the rights", () => {
    const offered = (detail: StatementDetail, split?: ReturnType<typeof action>) => {
      const { unmount } = renderStatement(detail, { split });
      const button = screen.queryByRole("button", { name: "Split by address" });
      unmount();
      return button !== null;
    };
    expect(offered(whole("draft"), action())).toBe(false);
    expect(offered(whole("uploaded"), action())).toBe(false);
    expect(offered({ ...whole("approved"), severalAddresses: false }, action())).toBe(false);
    expect(offered(whole("approved"))).toBe(false);
  });

  it("says on the old act that it was split, and where the new ones are", () => {
    renderStatement({ ...whole("superseded"), replacedByAddress: true }, { split: action() });
    expect(screen.getByText(/it was split into one statement per address/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "All statements of December 2026" })).toHaveAttribute(
      "href",
      expect.stringContaining("/billing/periods/2026-12"),
    );
  });
});
