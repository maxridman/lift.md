import { cleanup, screen, waitFor, within } from "@testing-library/react";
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
  contractId: ID,
  offerNumber: "OF-0007",
  opportunityId: OPP,
  registerNumber: "INST-2026-001",
  statement: null,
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
      `/sales/contracts/${ID}`,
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

describe("ContractsScreen milestones", () => {
  beforeEach(cleanup);

  it("lets management change milestones not yet due, with a reason", async () => {
    const update = vi.fn(async () => ({ ok: true as const, data: undefined }));
    renderWithIntl(
      <ToastProvider>
        <ContractsScreen
          tab="registered"
          rows={[
            contract({
              status: "registered",
              fixedMilestonesBani: 27_000_000n,
              editableMilestones: [
                {
                  id: OPP,
                  version: 2,
                  label: "Final",
                  amountBani: 27_000_000n,
                  dueKind: "date",
                  dueOn: "2027-06-30",
                },
              ],
            }),
          ]}
          canRegister={false}
          canSeeProjects={false}
          register={vi.fn()}
          updateMilestones={update}
        />
      </ToastProvider>,
    );
    await userEvent.click(screen.getAllByRole("button", { name: "Edit Milestones" })[0]!);
    const drawer = screen.getByRole("dialog", { name: "Payment Milestones of OF-0007" });
    const label = within(drawer).getByLabelText(/^Name/);
    await userEvent.clear(label);
    await userEvent.type(label, "Final payment");
    await userEvent.type(within(drawer).getByLabelText(/Reason/), "Client asked");
    await userEvent.click(within(drawer).getByRole("button", { name: "Save Milestones" }));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({
          contractId: ID,
          reason: "Client asked",
          milestones: [
            expect.objectContaining({
              id: OPP,
              version: 2,
              label: "Final payment",
              amountBani: 27_000_000n,
            }),
          ],
        }),
      ),
    );
  });

  it("offers no edit without the right or when nothing can change", () => {
    renderWithIntl(
      <ContractsScreen
        tab="registered"
        rows={[contract({ status: "registered", editableMilestones: [] })]}
        canRegister={false}
        canSeeProjects={false}
        register={vi.fn()}
        updateMilestones={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: "Edit Milestones" })).toBeNull();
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

  it("issues a due milestone after a confirmation and links issued ones", async () => {
    const user = userEvent.setup();
    const issue = vi.fn(async () => ({ ok: true as const, data: undefined }));
    renderWithIntl(
      <ToastProvider>
        <MilestonesScreen
          tab="all"
          issue={issue}
          rows={[
            milestone(),
            milestone({ id: PROJECT, label: "Unregistered", registerNumber: null }),
            milestone({
              id: OPP,
              label: "Billed",
              statement: { id: PROJECT, number: "SW-0042", paymentStatus: "partial" },
            }),
          ]}
        />
      </ToastProvider>,
    );
    expect(screen.getAllByText("Waits for Legal to register the contract").length).toBeGreaterThan(
      0,
    );
    expect(screen.getAllByRole("link", { name: "SW-0042" })[0]).toHaveAttribute(
      "href",
      expect.stringContaining(`/billing/statements/${PROJECT}`),
    );
    const buttons = screen.getAllByRole("button", { name: "Issue Statement" });
    await user.click(buttons[0]!);
    const dialog = await screen.findByRole("dialog", {
      name: 'Issue the statement for "Advance"?',
    });
    await user.click(within(dialog).getByRole("button", { name: "Issue" }));
    await waitFor(() => expect(issue).toHaveBeenCalledTimes(1));
    expect(issue).toHaveBeenCalledWith(expect.objectContaining({ milestoneId: ID }));
  });

  it("offers no issue button without the permission", () => {
    renderWithIntl(<MilestonesScreen tab="due" rows={[milestone()]} />);
    expect(screen.queryByRole("button", { name: "Issue Statement" })).toBeNull();
  });
});
