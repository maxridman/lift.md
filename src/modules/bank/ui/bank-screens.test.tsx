import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { BankAccountsScreen, type BankAccountView, groupIban } from "./accounts-screen";
import { BankCategoriesScreen, type RuleView } from "./categories-screen";
import { BankImportDetailScreen, type BankImportDetailView } from "./import-detail-screen";
import { BankImportsScreen } from "./imports-screen";
import { BankLineScreen, BankQueueScreen, type LineView } from "./transactions-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/bank/settings/accounts",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const account = (over: Partial<BankAccountView>): BankAccountView => ({
  id: "0194f1c2-0000-7000-8000-000000000001",
  iban: "MD24FT000000000000000001",
  label: "FinComBank MDL",
  bankBic: "FTMDMD2X",
  archived: false,
  ...over,
});

describe("BankAccountsScreen", () => {
  beforeEach(cleanup);

  it("lists accounts with grouped IBANs and hides changes without the permission", () => {
    renderWithIntl(
      <ToastProvider>
        <BankAccountsScreen
          accounts={[account({}), account({ id: "a2", label: "Old", archived: true })]}
          canWrite={false}
          create={vi.fn()}
          archive={vi.fn()}
        />
      </ToastProvider>,
    );
    expect(screen.getAllByText("MD24 FT00 0000 0000 0000 0001").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Archived").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Add Account" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Archive" })).toBeNull();
  });

  it("offers add, and archive only for active accounts, with the permission", () => {
    renderWithIntl(
      <ToastProvider>
        <BankAccountsScreen
          accounts={[account({}), account({ id: "a2", label: "Old", archived: true })]}
          canWrite
          create={vi.fn()}
          archive={vi.fn()}
        />
      </ToastProvider>,
    );
    expect(screen.getByRole("button", { name: "Add Account" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Archive" }).length).toBeGreaterThan(0);
  });

  it("groups an IBAN by four", () => {
    expect(groupIban("MD24AG000225100013104168")).toBe("MD24 AG00 0225 1000 1310 4168");
  });
});

const detail = (over: Partial<BankImportDetailView>): BankImportDetailView => ({
  id: "0194f1c2-0000-7000-8000-000000000009",
  status: "parsed",
  createdAt: "2026-12-12T10:00:00Z",
  committedAt: null,
  accountLabel: "FinComBank MDL",
  accountIban: "MD24FT000000000000000001",
  statementFrom: "2026-12-07",
  statementTo: "2026-12-11",
  creditTotalBani: "150000",
  debitTotalBani: "1000",
  creditCount: 1,
  debitCount: 1,
  newCount: 1,
  duplicateCount: 1,
  errorCode: null,
  errorDetail: null,
  preview: {
    warnings: [],
    days: [{ day: "2026-12-11", creditBani: "150000", debitBani: "1000", count: 2 }],
    lines: [
      {
        bookingDate: "2026-12-11",
        direction: "credit",
        amountBani: "150000",
        documentNumber: "17",
        counterpartyName: "CONTRAGENT 01 SRL",
        counterpartyIban: null,
        counterpartyIdno: null,
        purpose: "Plata factura EBO1234567",
        duplicate: false,
      },
      {
        bookingDate: "2026-12-11",
        direction: "debit",
        amountBani: "1000",
        documentNumber: "18",
        counterpartyName: "Comision",
        counterpartyIban: null,
        counterpartyIdno: null,
        purpose: "Comision",
        duplicate: true,
      },
    ],
  },
  ...over,
});

describe("bank import screens", () => {
  beforeEach(cleanup);

  it("shows the upload only with bank.import", () => {
    const props = { imports: [], maxBytes: 1024, uploadAction: vi.fn() };
    const { unmount } = renderWithIntl(
      <ToastProvider>
        <BankImportsScreen {...props} canImport={false} />
      </ToastProvider>,
    );
    expect(screen.queryByRole("button", { name: "Upload and Check" })).toBeNull();
    expect(screen.getByText("No statements imported yet")).toBeInTheDocument();
    unmount();
    renderWithIntl(
      <ToastProvider>
        <BankImportsScreen {...props} canImport />
      </ToastProvider>,
    );
    expect(screen.getByRole("button", { name: "Upload and Check" })).toBeDisabled();
  });

  it("shows totals per day, only new lines by default, and the commit", () => {
    renderWithIntl(
      <ToastProvider>
        <BankImportDetailScreen imp={detail({})} canImport commitAction={vi.fn()} />
      </ToastProvider>,
    );
    expect(screen.getByText("Totals per Day")).toBeInTheDocument();
    expect(screen.getAllByText("CONTRAGENT 01 SRL").length).toBeGreaterThan(0);
    expect(screen.queryAllByText("Comision")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Import New Lines" })).toBeEnabled();
  });

  it("explains a refused file with its line and field, and offers no commit", () => {
    renderWithIntl(
      <ToastProvider>
        <BankImportDetailScreen
          imp={detail({
            status: "failed",
            errorCode: "statement_invalid",
            errorDetail: { row: 3, field: "AMOUNT" },
            preview: null,
          })}
          canImport
          commitAction={vi.fn()}
        />
      </ToastProvider>,
    );
    expect(screen.getByText(/line 3, field AMOUNT/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Import New Lines" })).toBeNull();
  });
});

const line = (over: Partial<LineView>): LineView => ({
  id: "0194f1c2-0000-7000-8000-0000000000aa",
  bookingDate: "2026-12-10",
  direction: "credit",
  amountBani: "100000",
  status: "suggested",
  counterpartyName: "Asociația Test",
  counterpartyIban: "MD24FT000000000000000009",
  counterpartyIdno: null,
  purpose: "Plata EBO123456",
  documentNumber: "12",
  account: "FinComBank MDL",
  suggestions: [
    {
      id: "s1",
      rule: "R3",
      kind: "client",
      target: "Client Unu SRL",
      planCount: 1,
      planBani: "100000",
    },
  ],
  decisions: [],
  ...over,
});

const noop = vi.fn(async () => ({ ok: true as const, data: undefined }));
const lineActions = {
  confirm: noop,
  reject: noop,
  reverse: noop,
  matchByHand: noop,
  categorize: noop,
};

describe("BankQueueScreen", () => {
  beforeEach(cleanup);

  it("shows the tab counts, the rows and the suggested client", () => {
    renderWithIntl(
      <BankQueueScreen
        tab="review"
        counts={{ review: 1, unmatched: 3, matched: 0, debits: 2 }}
        rows={[
          {
            id: "r1",
            bookingDate: "2026-12-10",
            direction: "credit",
            amountBani: "100000",
            counterpartyName: "Asociația Test",
            counterpartyIban: null,
            purpose: "Plata",
            status: "suggested",
            rule: "R3",
            target: "Client Unu SRL",
          },
        ]}
      />,
    );
    expect(screen.getByRole("heading", { name: "Review Queue", level: 1 })).toBeTruthy();
    expect(screen.getAllByText("Client Unu SRL").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Known Payer").length).toBeGreaterThan(0);
    expect(screen.getByRole("tab", { name: /Unmatched/ })).toBeTruthy();
  });
});

describe("BankLineScreen", () => {
  beforeEach(cleanup);

  it("offers confirm, match by hand and category with the permissions", () => {
    renderWithIntl(
      <ToastProvider>
        <BankLineScreen
          line={line({})}
          clients={[{ id: "c1", name: "Client Unu SRL", idno: null }]}
          categories={[]}
          can={{ match: true, payments: true, assign: true, remember: true }}
          actions={lineActions}
        />
      </ToastProvider>,
    );
    expect(screen.getByRole("button", { name: "Confirm" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Match to a Client" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Give a Category" })).toBeTruthy();
    expect(screen.getByText(/Pays 1 statement/)).toBeTruthy();
  });

  it("is read-only without the decision permissions", () => {
    renderWithIntl(
      <ToastProvider>
        <BankLineScreen
          line={line({})}
          clients={[]}
          categories={[]}
          can={{ match: true, payments: false, assign: false, remember: false }}
          actions={lineActions}
        />
      </ToastProvider>,
    );
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Match to a Client" })).toBeNull();
    expect(screen.getByText("You can see this line but not decide on it.")).toBeTruthy();
  });

  it("shows the decision and offers reverse on a matched line", () => {
    renderWithIntl(
      <ToastProvider>
        <BankLineScreen
          line={line({
            status: "matched",
            suggestions: [],
            decisions: [
              {
                id: "m1",
                kind: "client_payment",
                target: "Client Unu SRL",
                rule: "R1",
                auto: true,
                paymentId: "p1",
                decidedAt: "2026-12-10T10:00:00Z",
                reversedAt: null,
                reverseReason: null,
              },
            ],
          })}
          clients={[]}
          categories={[]}
          can={{ match: true, payments: true, assign: true, remember: true }}
          actions={lineActions}
        />
      </ToastProvider>,
    );
    expect(screen.getByRole("button", { name: "Reverse" })).toBeTruthy();
    expect(screen.getByText("Active")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
  });
});

describe("BankCategoriesScreen", () => {
  beforeEach(cleanup);

  const rules: RuleView[] = [
    {
      id: "r1",
      category: "Bank Fees",
      counterpartyIban: "MD24FT000000000000000001",
      counterpartyIdno: null,
      purposeContains: null,
      createdAt: "2026-12-12T09:00:00Z",
    },
    {
      id: "r2",
      category: "Rent",
      counterpartyIban: null,
      counterpartyIdno: "1003600000001",
      purposeContains: null,
      createdAt: "2026-12-12T09:00:00Z",
    },
  ];
  const categories = [
    { id: "c1", name: "Bank Fees", appliesTo: "debit" as const, archived: false },
    { id: "c2", name: "Other Income", appliesTo: "credit" as const, archived: true },
  ];

  it("shows rules and categories read-only without the settings right", () => {
    renderWithIntl(
      <ToastProvider>
        <BankCategoriesScreen
          categories={categories}
          rules={rules}
          canWrite={false}
          archive={vi.fn()}
        />
      </ToastProvider>,
    );
    expect(screen.getAllByText("MD24 FT00 0000 0000 0000 0001").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Fiscal code 1003600000001").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Payments In").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /Archive/ })).toBeNull();
  });

  it("archives a rule after confirmation", async () => {
    const archive = vi.fn().mockResolvedValue({ ok: true, data: null });
    const user = userEvent.setup();
    renderWithIntl(
      <ToastProvider>
        <BankCategoriesScreen categories={categories} rules={rules} canWrite archive={archive} />
      </ToastProvider>,
    );
    await user.click(
      screen.getAllByRole("button", { name: "Archive: the rule for Bank Fees" })[0]!,
    );
    const dialog = await screen.findByRole("dialog", { name: "Archive this rule?" });
    await user.click(within(dialog).getByRole("button", { name: "Archive" }));
    expect(archive).toHaveBeenCalledWith({ id: "r1" });
  });

  it("explains how rules are made when there are none", () => {
    renderWithIntl(
      <ToastProvider>
        <BankCategoriesScreen categories={categories} rules={[]} canWrite archive={vi.fn()} />
      </ToastProvider>,
    );
    expect(screen.getByText("No rules yet")).toBeDefined();
  });
});
