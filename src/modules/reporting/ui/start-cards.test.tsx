import { cleanup, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "../../../../tests/utils/render";
import { HOME_FIGURES } from "../engine/home-layout";
import { PROBLEM_KEYS } from "../engine/problems";
import { mainFigures } from "../service/home-figures";
import { AttentionCard, FailedCard, FiguresRow, MainDebtorsCard, MoneyCard } from "./start-cards";
import { CLIENT, emptyFigures as empty, fullFigures as full } from "./start-fixtures";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const period = { month: "2026-12", statements: 215, drafts: 75, live: 140 };
const counts = Object.fromEntries(PROBLEM_KEYS.map((k, i) => [k, i + 1]));
const source = { figures: { ...full, bankToReviewBani: 2_315_000n }, counts, period };
const link = (name: RegExp) => screen.getByRole("link", { name });

describe("the main figures", () => {
  it("open the list behind each one", () => {
    renderWithIntl(<FiguresRow {...source} show={HOME_FIGURES} />);
    for (const [name, href] of [
      [/^Overdue Receivables/, "/billing/receivables?f.status=overdue"],
      [/^Paid for November 2026/, "/billing/periods/2026-11"],
      [/^Elevators Stopped Now/, "/servicing/idle-periods#stopped-now"],
      [/^New Leads/, "/sales?view=list&f.created=2026-11-14.."],
      [/^Statements to Check/, "/billing/periods/2026-12"],
      [/^Payments to Review/, "/bank/transactions?tab=review"],
      [/^To Be Paid by Clients/, "/billing/receivables"],
      [/^Stops to Confirm/, "/servicing/idle-periods"],
      [/^Spare Parts to Approve/, "/servicing/parts"],
      [/^Statement Edits/, "/servicing/act-edits"],
      [/^Active Projects/, "/projects"],
      [/^Overdue Project Tasks/, "/projects?f.overdue=1"],
      [/^Open Opportunities/, "/sales"],
      [/^Payment Milestones Not Billed/, "/billing/milestones?tab=due"],
      [/^Late Supplier Orders/, "/procurement/requests?tab=ordered&late=1"],
    ] as const) {
      expect(link(name).getAttribute("href")).toContain(href);
    }
    expect(screen.getAllByRole("link")).toHaveLength(HOME_FIGURES.length);
  });

  it("say how the figure stands", () => {
    renderWithIntl(<FiguresRow {...source} show={HOME_FIGURES} />);
    // The latest billed month, not the current one that has no bills yet.
    expect(link(/^Paid for/)).toHaveTextContent("68 % of what was billed");
    expect(link(/^Elevators Stopped Now/)).toHaveTextContent("3 fewer than a week ago");
    expect(link(/^Statements to Check/)).toHaveTextContent("Approved: 140 of 215");
    expect(link(/^To Be Paid/)).toHaveTextContent("53,00");
  });

  it("compare stops with a week ago in both directions", () => {
    const stopped = (weekAgo: number) => {
      cleanup();
      const figures = { ...full, idle: { ...full.idle!, weekAgo } };
      renderWithIntl(<FiguresRow {...source} figures={figures} show={["stopped"]} />);
      return link(/^Elevators Stopped Now/);
    };
    expect(stopped(1)).toHaveTextContent("3 more than a week ago");
    expect(stopped(4)).toHaveTextContent("As many as a week ago");
  });

  it("are picked only among those the reader's data can fill", () => {
    expect(mainFigures({ figures: empty, counts: {}, period: null }, "management")).toEqual([]);
    expect(mainFigures(source, "accounting")).toEqual([
      "actsToApprove",
      "paymentsToReview",
      "owed",
      "overdue",
    ]);
    // Nothing billed yet: no share of nothing.
    const accounting = { ...full.accounting!, months: [] };
    expect(
      mainFigures({ figures: { ...empty, accounting }, counts: {}, period: null }, "management"),
    ).toEqual([]);
    // A zero is still a figure.
    expect(
      mainFigures({ figures: empty, counts: { idleToConfirm: 0 }, period: null }, "servicing"),
    ).toEqual(["stopsToConfirm"]);
  });
});

describe("Needs Attention", () => {
  it("lists every kind of open item with its list", () => {
    renderWithIntl(
      <AttentionCard problems={PROBLEM_KEYS.map((key) => ({ key, n: 2 }))} today="2026-12-13" />,
    );
    const items = within(screen.getByRole("list", { name: "Needs Attention" })).getAllByRole(
      "link",
    );
    expect(items).toHaveLength(PROBLEM_KEYS.length);
    expect(items[0]).toHaveTextContent(/e-Factura/);
    expect(link(/Project tasks past/).getAttribute("href")).toContain("/projects?f.overdue=1");
    expect(link(/regenerate/).getAttribute("href")).toContain(
      "/billing/periods/2026-12?f.show=flagged",
    );
  });

  it("opens returned edits in the month they are in", () => {
    renderWithIntl(
      <AttentionCard
        problems={[{ key: "actEditsReturned", n: 1 }]}
        today="2026-12-13"
        returnedMonth="2026-11"
      />,
    );
    expect(screen.getByRole("link").getAttribute("href")).toContain("/billing/acts?month=2026-11");
  });

  it("says so when nothing waits", () => {
    renderWithIntl(<AttentionCard problems={[]} today="2026-12-13" />);
    expect(screen.getByText("Nothing needs attention right now.")).toBeInTheDocument();
  });
});

it("a block that failed keeps its name and says so", () => {
  renderWithIntl(<FailedCard block="today" />);
  expect(screen.getByRole("heading", { name: "Today" })).toBeInTheDocument();
  expect(screen.getByText(/could not be loaded/)).toBeInTheDocument();
});

describe("money blocks", () => {
  it("names the main debtors with the days they are late", () => {
    renderWithIntl(<MainDebtorsCard debtors={full.debtors!} today="2026-08-11" />);
    expect(link(/Debtor SRL/).getAttribute("href")).toContain(`/billing/clients/${CLIENT}`);
    expect(screen.getByText("10 days late")).toBeInTheDocument();
    cleanup();
    renderWithIntl(
      <MainDebtorsCard debtors={{ ...full.debtors!, clients: [] }} today="2026-08-11" />,
    );
    expect(screen.getByText("No client is overdue.")).toBeInTheDocument();
  });

  it("says when nothing was billed yet", () => {
    const { months } = full.accounting!;
    const zeros = months.map((m) => ({ ...m, billedBani: 0n, collectedBani: 0n }));
    for (const none of [[], zeros]) {
      cleanup();
      renderWithIntl(<MoneyCard accounting={{ ...full.accounting!, months: none }} />);
      expect(screen.getByText("Nothing has been billed yet.")).toBeInTheDocument();
    }
  });
});
