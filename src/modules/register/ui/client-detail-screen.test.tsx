import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { ClientDetail } from "../service/queries";
import { ClientDetailScreen } from "./client-detail-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/register/clients/x",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);
// Server actions are not called here; keep the server code out of the test.
vi.mock("../actions", () => ({
  addBankAccountAction: vi.fn(),
  addContactAction: vi.fn(),
  archiveBankAccountAction: vi.fn(),
  archiveClientAction: vi.fn(),
  archiveContactAction: vi.fn(),
  createBuildingAction: vi.fn(),
  createContractAction: vi.fn(),
  createElevatorAction: vi.fn(),
  setPrimaryBankAccountAction: vi.fn(),
  updateBuildingAction: vi.fn(),
  updateClientAction: vi.fn(),
  updateContactAction: vi.fn(),
}));

const client = {
  id: "0194f1c2-0000-7000-8000-000000000001",
  legalName: "Asociația de Coproprietari 5",
  shortName: "APC 5",
  legalForm: "APC",
  idno: "1003600044662",
  vatPayerCode: null,
  legalAddress: "mun. Bălți, str. Independenței 2",
  email: null,
  phone: null,
  documentLocale: "ro",
  externalRef: null,
  notes: null,
  archived: false,
  updatedAt: "2026-12-14T08:00:00.000Z",
  bankAccounts: [],
  contacts: [],
  buildings: [],
  contracts: [],
} as unknown as ClientDetail;

describe("ClientDetailScreen", () => {
  it("puts the tabs right under the header, above the details and the State Register", () => {
    renderWithIntl(
      <ToastProvider>
        <ClientDetailScreen
          client={client}
          elevators={[]}
          setBuildingType={vi.fn()}
          registerPanel={<section aria-label="State register panel" />}
        />
      </ToastProvider>,
    );
    const tabs = screen.getByRole("tablist");
    const details = screen.getByRole("heading", { name: "Company details" });
    const register = screen.getByRole("region", { name: "State register panel" });
    const follows = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(tabs, details)).toBe(true);
    expect(follows(details, register)).toBe(true);
  });
});
