import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { type ContractRowView, ContractsScreen } from "./contracts-screen";
import { type MilestoneRowView, MilestonesScreen } from "./milestones-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/sales/contracts",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const ID = "0194f1c2-0000-7000-8000-000000000001";
const OPP = "0194f1c2-0000-7000-8000-000000000002";
const PROJECT = "0194f1c2-0000-7000-8000-000000000003";

const contract = (over: Partial<ContractRowView> = {}): ContractRowView => ({
  id: ID,
  offerNumber: "OF-0007",
  title: "Block on Dacia 12",
  opportunityId: OPP,
  client: "Dacia 12 Association",
  status: "awaiting_registration",
  totalGrossBani: 54_000_000n,
  registerNumber: null,
  projectId: PROJECT,
  createdAt: "2026-12-13T09:00:00Z",
  ...over,
});

const milestone = (over: Partial<MilestoneRowView> = {}): MilestoneRowView => ({
  id: ID,
  label: "Advance",
  amountBani: 27_000_000n,
  dueKind: "signing",
  dueStage: null,
  dueOn: null,
  dueAt: "2026-12-14T09:00:00Z",
  due: true,
  client: "Dacia 12 Association",
  offerNumber: "OF-0007",
  opportunityId: OPP,
  registerNumber: "INST-2026-001",
  ...over,
});

describe("ContractsScreen", () => {
  beforeEach(cleanup);

  it("lists contracts with links and lets Legal register one", async () => {
    const register = vi.fn(async () => ({ ok: true as const, data: undefined }));
    renderWithIntl(
      <ToastProvider>
        <ContractsScreen
          tab="awaiting_registration"
          rows={[contract()]}
          canRegister
          canSeeProjects
          register={register}
        />
      </ToastProvider>,
    );
    expect(screen.getAllByRole("link", { name: "OF-0007" })[0]).toHaveAttribute(
      "href",
      `/sales/opportunities/${OPP}?tab=offers`,
    );
    expect(screen.getAllByRole("link", { name: "Open Project" })[0]).toHaveAttribute(
      "href",
      `/projects/${PROJECT}`,
    );
    await userEvent.click(screen.getAllByRole("button", { name: "Register" })[0]!);
    const drawer = screen.getByRole("dialog", { name: "Register Contract for OF-0007" });
    await userEvent.type(within(drawer).getByLabelText(/Contract Number/), "INST-2026-001");
    await userEvent.type(within(drawer).getByLabelText(/Signed On/), "14.12.2026");
    await userEvent.click(within(drawer).getByRole("button", { name: "Register" }));
    expect(register).toHaveBeenCalledWith(
      expect.objectContaining({
        id: ID,
        kind: "installation",
        number: "INST-2026-001",
        signedOn: "2026-12-14",
      }),
    );
  });

  it("hides registering without the right and projects without projects.read", () => {
    renderWithIntl(
      <ContractsScreen
        tab="awaiting_registration"
        rows={[contract()]}
        canRegister={false}
        canSeeProjects={false}
        register={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: "Register" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Open Project" })).toBeNull();
  });
});

describe("MilestonesScreen", () => {
  beforeEach(cleanup);

  it("shows when each milestone is due and its status", () => {
    renderWithIntl(
      <MilestonesScreen
        tab="all"
        rows={[
          milestone(),
          milestone({
            id: OPP,
            label: "Installed",
            dueKind: "stage",
            dueStage: "installation",
            dueAt: null,
            due: false,
          }),
        ]}
      />,
    );
    expect(screen.getAllByText("on signing")[0]).toBeInTheDocument();
    expect(screen.getAllByText("after Installation")[0]).toBeInTheDocument();
    expect(screen.getAllByText("INST-2026-001 · OF-0007").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("Due").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Upcoming").length).toBeGreaterThan(0);
  });
});
