import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { StartFigures } from "../service/overview";
import {
  AccountingCard,
  CreditorsCard,
  DebtorsCard,
  ForecastCard,
  ProjectsCard,
  SalesCard,
} from "./overview-cards";
import { CLIENT, fullFigures as full } from "./start-fixtures";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const href = (name: RegExp | string) =>
  screen.getAllByRole("link", { name })[0]!.getAttribute("href") ?? "";

describe("the management cards", () => {
  it("link each figure to its list, already filtered", () => {
    renderWithIntl(
      <>
        <DebtorsCard debtors={full.debtors!} />
        <CreditorsCard creditors={full.creditors} categoryNames={{ salaries: "Salaries" }} />
        <ProjectsCard projects={full.projects!} />
        <SalesCard sales={full.sales!} />
        <AccountingCard accounting={full.accounting!} />
      </>,
    );
    expect(href(/^Servicing$/)).toContain("/billing/receivables?i.f.department=servicing");
    expect(href("Salaries")).toContain(
      "/bank/transactions?tab=matched&category=salaries&month=2026-11",
    );
    expect(href("Uncategorized")).toContain("/bank/transactions?tab=debits&month=2026-11");
    expect(href("Debtor SRL")).toContain(`/billing/clients/${CLIENT}`);
    expect(href(/Ordering/)).toContain("/projects?f.stage=ordering&f.status=active");
    expect(href("October 2026")).toContain("/billing/periods/2026-10");
  });

  it("show only the parts of What We Owe the reader may open", () => {
    renderWithIntl(
      <CreditorsCard
        creditors={{ ...full.creditors, credits: null, lastMonthSpending: null }}
        categoryNames={{}}
      />,
    );
    expect(screen.getByText("Open supplier orders")).toBeInTheDocument();
    expect(screen.queryByText("Credits to clients")).toBeNull();
    expect(screen.queryByText(/^Spending/)).toBeNull();
  });

  it("show the cash forecast in short amounts with the exact one on hover", () => {
    const month = (m: string, feesBani: bigint) => ({
      month: m,
      feesBani,
      receivablesBani: 0n,
      milestonesBani: 0n,
      outflowBani: 0n,
      netBani: feesBani,
    });
    const forecast = {
      months: [
        month("2026-12-01", 0n),
        month("2027-01-01", 78_305_000n),
        month("2027-02-01", 123_456_789n),
      ],
      atRiskBani: 0n,
      unscheduledMilestonesBani: 0n,
      spendingByCategory: [],
      uncategorizedDebitsBani: 0n,
    } as StartFigures["forecast"];
    renderWithIntl(<ForecastCard forecast={forecast!} />);
    const card = screen.getByRole("table", { name: "Cash Forecast" });
    expect(within(card).getAllByText("783k lei")[0]).toHaveAttribute(
      "title",
      "783\u00a0050,00\u00a0lei",
    );
    expect(within(card).getAllByText("1,2M lei")).toHaveLength(2);
    expect(within(card).queryByText(/,00 lei$/)).toBeNull();
  });
});
