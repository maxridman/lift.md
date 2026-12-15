import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { type ContractMilestoneView, ContractScreen } from "./contract-screen";
import { ContractsScreen } from "./contracts-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/sales/contracts/x",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const ID = "0194f1c2-0000-7000-8000-000000000011";
const ST = "0194f1c2-0000-7000-8000-000000000012";

const milestone = (over: Partial<ContractMilestoneView> = {}): ContractMilestoneView => ({
  id: "0194f1c2-0000-7000-8000-000000000013",
  version: 1,
  label: "Avans",
  amountBani: 30_000_000n,
  dueKind: "signing",
  dueStage: null,
  dueOn: null,
  due: true,
  statement: null,
  billed: false,
  ...over,
});

describe("ContractScreen (ADR-082)", () => {
  beforeEach(cleanup);

  it("shows a contract made by hand and links a billed milestone to its statement", () => {
    renderWithIntl(
      <ToastProvider>
        <ContractScreen
          contract={{
            id: ID,
            offerNumber: null,
            title: "Elevator installation",
            opportunityId: null,
            client: "Dacia 12 SRL",
            status: "registered",
            totalGrossBani: 60_000_000n,
            registerNumber: "INST-2026-900",
            projectId: null,
            createdAt: "2026-12-15T09:00:00Z",
          }}
          origin="manual"
          clientHref="/register/clients/c"
          registerHref="/register/contracts/r"
          milestones={[
            milestone({
              statement: { id: ST, number: "SW-2026-00001", paymentStatus: "unpaid" },
              billed: true,
            }),
            milestone({
              id: "0194f1c2-0000-7000-8000-000000000014",
              label: "La montaj",
              due: false,
            }),
          ]}
        />
      </ToastProvider>,
    );
    expect(
      screen.getByRole("heading", { name: /INST-2026-900 · Elevator installation/ }),
    ).toBeTruthy();
    expect(screen.getByText("Entered by hand")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "SW-2026-00001" })[0]).toHaveAttribute(
      "href",
      `/billing/statements/${ST}`,
    );
    expect(screen.getAllByRole("link", { name: "INST-2026-900" })[0]).toHaveAttribute(
      "href",
      "/register/contracts/r",
    );
  });

  it("opens the New Sales Contract form for Legal", async () => {
    const create = vi.fn(async () => ({ ok: true as const, data: undefined }));
    renderWithIntl(
      <ToastProvider>
        <ContractsScreen
          tab="registered"
          rows={[]}
          canRegister
          canSeeProjects={false}
          register={vi.fn()}
          create={create}
          sites={[{ value: `${ID}:${ST}`, label: "Dacia 12 SRL · str. Dacia 12" }]}
        />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "New Sales Contract" }));
    const drawer = screen.getByRole("dialog", { name: "New Sales Contract" });
    expect(within(drawer).getByLabelText(/Client and Building/)).toBeTruthy();
    expect(within(drawer).getByLabelText(/Subject/)).toBeTruthy();
    expect(within(drawer).getByRole("button", { name: "Create Contract" })).toBeTruthy();
  });
});
