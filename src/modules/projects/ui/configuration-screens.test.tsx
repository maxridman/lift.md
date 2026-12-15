import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { ConfigurationCard } from "./configuration-card";
import { type PermitActions, PermitsBoard, type PermitView } from "./permits-board";

/* CRM revision 2 PR B (ADR-080): the configuration steps card and the Permits board. */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/projects/x",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

afterEach(cleanup);

const ok = () => vi.fn(async () => ({ ok: true as const, data: undefined }));
const PROJECT = "0194f1c2-0000-7000-8000-000000000001";

const permit = (over: Partial<PermitView>): PermitView => ({
  id: "p1",
  authority: "ctsic",
  authorityName: null,
  status: "to_prepare",
  version: 1,
  responsibleId: null,
  responsible: null,
  submittedOn: null,
  documentNumber: null,
  receivedOn: null,
  notes: null,
  cancelReason: null,
  files: [],
  ...over,
});

describe("ConfigurationCard", () => {
  const steps = [
    {
      kind: "shaft_construction" as const,
      status: "done" as const,
      version: 2,
      updatedBy: "Ana Manager",
      updatedAt: "2026-12-15T09:00:00Z",
    },
    {
      kind: "installation_design" as const,
      status: "not_started" as const,
      version: 1,
      updatedBy: null,
      updatedAt: null,
    },
  ];

  it("shows both steps and how much of the prepayment is paid", () => {
    renderWithIntl(
      <ToastProvider>
        <ConfigurationCard
          projectId={PROJECT}
          steps={steps}
          prepayment={{ requiredBani: 1_000_000n, paidBani: 250_000n }}
          canManage={false}
          showAmounts
          open
          setStep={ok()}
        />
      </ToastProvider>,
    );
    expect(screen.getByText("Shaft Construction")).toBeTruthy();
    expect(screen.getByText("Installation Design")).toBeTruthy();
    expect(screen.getByText("Not paid")).toBeTruthy();
    expect(screen.getByText(/2[\s\u00a0.]?500,00/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
  });

  it("lets a manager change a step with the version seen", async () => {
    const setStep = ok();
    renderWithIntl(
      <ToastProvider>
        <ConfigurationCard projectId={PROJECT} steps={steps} canManage open setStep={setStep} />
      </ToastProvider>,
    );
    await userEvent.click(screen.getAllByRole("button", { name: "Change" })[1]!);
    await userEvent.click(await screen.findByRole("menuitem", { name: "In Progress" }));
    expect(setStep).toHaveBeenCalledWith({
      projectId: PROJECT,
      kind: "installation_design",
      status: "in_progress",
      version: 1,
    });
  });
});

describe("PermitsBoard", () => {
  const actions = (): PermitActions => ({
    addPermit: ok(),
    updatePermit: ok(),
    movePermit: ok(),
    cancelPermit: ok(),
    attachPermitFiles: ok(),
  });

  function renderBoard(canManage: boolean, permits: PermitView[]) {
    const acts = actions();
    renderWithIntl(
      <ToastProvider>
        <PermitsBoard
          projectId={PROJECT}
          permits={permits}
          staff={[{ value: "u1", label: "Ana Manager" }]}
          canManage={canManage}
          open
          actions={acts}
        />
      </ToastProvider>,
    );
    return acts;
  }

  it("shows permits in their columns and cancelled ones below, read only without rights", () => {
    renderBoard(false, [
      permit({ id: "a", status: "submitted", responsible: "Ana Manager", documentNumber: "17" }),
      permit({ id: "b", authority: "inst", status: "approved" }),
      permit({
        id: "c",
        authority: "other",
        authorityName: "Primăria",
        status: "cancelled",
        cancelReason: "Not needed",
      }),
    ]);
    expect(screen.getByText("CTSiC")).toBeTruthy();
    expect(screen.getByText(/Ana Manager · No. 17/)).toBeTruthy();
    expect(screen.getByText("Primăria: Not needed")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add Permit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit CTSiC" })).toBeNull();
  });

  it("cancels a permit only with a reason", async () => {
    const acts = renderBoard(true, [permit({ id: "a", version: 3 })]);
    await userEvent.click(screen.getByRole("button", { name: "Cancel CTSiC" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByRole("textbox"), "Not needed for this building");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel Permit" }));
    expect(acts.cancelPermit).toHaveBeenCalledWith({
      id: "a",
      version: 3,
      reason: "Not needed for this building",
    });
  });
});
