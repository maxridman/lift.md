import { cleanup, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { BankAccountsScreen, type BankAccountView, groupIban } from "./accounts-screen";
import { BankImportDetailScreen, type BankImportDetailView } from "./import-detail-screen";
import { BankImportsScreen } from "./imports-screen";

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
