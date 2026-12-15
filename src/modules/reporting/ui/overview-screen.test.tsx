import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { Overview } from "../service/overview";
import { OverviewScreen, type OverviewScreenProps } from "./overview-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/overview",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const CLIENT = "0194f1c2-0000-7000-8000-0000000000c1";
const empty: Overview = {
  today: "2026-12-13",
  problems: [],
  debtors: null,
  creditors: { credits: null, supplierOrders: null, lastMonthSpending: null },
  idle: null,
  projects: null,
  accounting: null,
  sales: null,
  forecast: null,
};

const full: Overview = {
  ...empty,
  problems: [
    { key: "efacturaFailed", n: 2 },
    { key: "tasksOverdue", n: 3 },
  ],
  debtors: {
    buckets: { current: 100n, d1_30: 200n, d31_60: 0n, d61_90: 0n, d90_plus: 5_000n },
    overdueBani: 5_200n,
    overdueClients: 1,
    byDepartment: {
      servicing: { outstandingBani: 5_300n, overdueBani: 5_200n },
      projects: { outstandingBani: 0n, overdueBani: 0n },
      installation: { outstandingBani: 0n, overdueBani: 0n },
      other: { outstandingBani: 0n, overdueBani: 0n },
    },
    clients: [
      {
        clientId: CLIENT,
        clientName: "Debtor SRL",
        outstandingBani: 5_300n,
        overdueBani: 5_200n,
        oldestDue: "2026-08-01",
      },
    ],
  },
  creditors: {
    credits: {
      totalBani: 900n,
      clients: [{ clientId: CLIENT, clientName: "Debtor SRL", creditBani: 900n }],
    },
    supplierOrders: [{ supplierId: null, supplierName: "Kone SRL", n: 2, late: 1 }],
    lastMonthSpending: {
      month: "2026-11-01",
      byCategory: [
        { categoryKey: "salaries", amountBani: 10_000n },
        { categoryKey: "~none", amountBani: 500n },
      ],
    },
  },
  idle: {
    open: 4,
    affectingFee: 3,
    daysStopped: 20,
    byMonth: [{ month: "2026-12-01", idleDays: 20, elevators: 4 }],
  },
  projects: [{ stage: "ordering", status: "active", n: 2 }],
  sales: {
    leadsSince: "2026-11-14",
    leadsBySource: [{ source: "phone", n: 3 }],
    pipeline: [{ stage: "lead", n: 3, estimatedBani: 0n }],
  },
};

function renderOverview(over: Partial<OverviewScreenProps> = {}) {
  const refresh = vi.fn(async () => ({ ok: true as const, data: { status: "queued" } }));
  renderWithIntl(
    <ToastProvider>
      <OverviewScreen
        overview={full}
        asOf="2026-12-13T00:30:00Z"
        lastFailedAt={null}
        now="2026-12-13T08:00:00Z"
        categoryNames={{ salaries: "Salaries" }}
        canRefresh
        refresh={refresh}
        {...over}
      />
    </ToastProvider>,
  );
  return refresh;
}

const href = (name: RegExp | string) =>
  screen.getAllByRole("link", { name })[0]!.getAttribute("href") ?? "";

describe("OverviewScreen", () => {
  beforeEach(cleanup);

  it("links each figure to its list, already filtered", () => {
    renderOverview();
    expect(href(/Project tasks past their due date/)).toContain("/projects?f.overdue=1");
    expect(href(/Overdue Receivables/)).toContain("/billing/receivables?f.status=overdue");
    expect(href(/^Servicing$/)).toContain("/billing/receivables?i.f.department=servicing");
    expect(href(/Elevators Stopped Now/)).toContain("/servicing/idle-periods#stopped-now");
    expect(href(/New Leads/)).toContain("/sales?view=list&f.created=2026-11-14..");
    expect(href("Salaries")).toContain(
      "/bank/transactions?tab=matched&category=salaries&month=2026-11",
    );
    expect(href("Uncategorized")).toContain("/bank/transactions?tab=debits&month=2026-11");
    expect(href("Debtor SRL")).toContain(`/billing/clients/${CLIENT}`);
    expect(href(/Ordering/)).toContain("/projects?f.stage=ordering&f.status=active");
  });

  it("shows the cash forecast in short amounts with the exact one on hover", () => {
    const month = (m: string, feesBani: bigint) => ({
      month: m,
      feesBani,
      receivablesBani: 0n,
      milestonesBani: 0n,
      outflowBani: 0n,
      netBani: feesBani,
    });
    renderOverview({
      overview: {
        ...empty,
        forecast: {
          months: [
            month("2026-12-01", 0n),
            month("2027-01-01", 78_305_000n),
            month("2027-02-01", 123_456_789n),
          ],
          atRiskBani: 0n,
          unscheduledMilestonesBani: 0n,
          spendingByCategory: [],
          uncategorizedDebitsBani: 0n,
        },
      } as Overview,
    });
    const card = screen.getByRole("table", { name: "Cash Forecast" });
    expect(within(card).getAllByText("783k lei")[0]).toHaveAttribute(
      "title",
      "783\u00a0050,00\u00a0lei",
    );
    expect(within(card).getAllByText("1,2M lei")).toHaveLength(2);
    expect(within(card).queryByText(/,00 lei$/)).toBeNull();
  });

  it("lists problems most urgent first", () => {
    renderOverview();
    const list = screen.getByRole("list", { name: "Needs Attention" });
    const items = within(list)
      .getAllByRole("listitem")
      .map((li) => li.textContent);
    expect(items[0]).toMatch(/e-Factura/);
    expect(items[1]).toMatch(/Project tasks/);
  });

  it("shows only the cards the service returned", () => {
    renderOverview({ overview: { ...empty, sales: full.sales } });
    expect(screen.getByText("Sales Pipeline")).toBeTruthy();
    expect(screen.queryByText("Debtors")).toBeNull();
    expect(screen.queryByText("Cash Forecast")).toBeNull();
    expect(screen.queryByText("What We Owe")).toBeNull();
    expect(screen.getByText("Nothing needs attention right now.")).toBeTruthy();
  });

  it("warns when the figures are more than a day old or the last refresh failed", () => {
    renderOverview({ asOf: "2026-12-11T00:30:00Z" });
    expect(screen.getByText("The figures may be out of date")).toBeTruthy();
    cleanup();
    renderOverview({ lastFailedAt: "2026-12-13T02:30:00Z" });
    expect(screen.getByText(/The last refresh failed/)).toBeTruthy();
    cleanup();
    renderOverview();
    expect(screen.queryByText("The figures may be out of date")).toBeNull();
  });

  it("offers Refresh Now only with the permission, and asks the server once", async () => {
    const refresh = renderOverview();
    await userEvent.click(screen.getByRole("button", { name: "Refresh Now" }));
    expect(refresh).toHaveBeenCalledTimes(1);
    cleanup();
    renderOverview({ canRefresh: false });
    expect(screen.queryByRole("button", { name: "Refresh Now" })).toBeNull();
  });
});
