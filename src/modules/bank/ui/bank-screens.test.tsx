import { cleanup, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { BankAccountsScreen, type BankAccountView, groupIban } from "./accounts-screen";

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
