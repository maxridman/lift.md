import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { ReactNode } from "react";

import { type ElevatorSpecView, type VendorRequestView } from "./elevator-spec-card";
import {
  type NewClientSlot,
  type OpportunityActions,
  OpportunityScreen,
  type OpportunityView,
} from "./opportunity-screen";
import { type OpportunityCardView, type SalesActions, SalesScreen } from "./sales-screen";

const search = { current: new URLSearchParams() };
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/sales",
  useSearchParams: () => search.current,
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const ok = () =>
  vi.fn<(values: unknown) => Promise<{ ok: true; data: undefined }>>(async () => ({
    ok: true as const,
    data: undefined,
  }));
const ID = "0194f1c2-0000-7000-8000-000000000001";

const card = (over: Partial<OpportunityCardView> = {}): OpportunityCardView => ({
  id: ID,
  number: "OP-0001",
  title: "Block on Dacia 12",
  stage: "qualified",
  who: "Dacia 12 Association",
  owner: "Ana Sales",
  estimatedBani: 45_000_000n,
  source: "phone",
  createdOn: "2026-12-01",
  ...over,
});

const opportunity = (over: Partial<OpportunityView> = {}): OpportunityView => ({
  id: ID,
  number: "OP-0001",
  title: "Block on Dacia 12",
  stage: "lead",
  version: 1,
  site: null,
  siteLabel: null,
  prospectName: "Dacia 12 Association",
  prospectPhone: "+37369123456",
  prospectEmail: null,
  source: "phone",
  projectStage: "design_approved",
  buildingStage: null,
  ownerId: "0194f1c2-0000-7000-8000-0000000000aa",
  owner: "Ana Sales",
  estimatedBani: null,
  notes: null,
  lostReason: null,
  ...over,
});

const spec = (over: Partial<ElevatorSpecView> = {}): ElevatorSpecView => ({
  id: "0194f1c2-0000-7000-8000-000000000051",
  version: 1,
  quantity: 2,
  kind: "passenger",
  loadKg: 630,
  speed: "1.60",
  stops: 9,
  travelHeightMm: null,
  shaftWidthMm: 1700,
  shaftDepthMm: 1800,
  pitDepthMm: null,
  headroomMm: null,
  machineRoom: "without",
  doorType: null,
  doorWidthMm: null,
  cabinFinish: null,
  notes: null,
  ...over,
});

const request = (over: Partial<VendorRequestView> = {}): VendorRequestView => ({
  id: "0194f1c2-0000-7000-8000-000000000061",
  vendorName: "Vendor A",
  requirements: "8 stops, 630 kg",
  status: "received",
  requestedAt: "2026-12-13T09:00:00Z",
  requestedBy: "Ana Sales",
  files: [{ id: "f1", name: "spec.pdf", mimeType: "application/pdf", sizeBytes: 10 }],
  ...over,
});

function renderBoard(canWrite: boolean, cards = [card()], view: "board" | "list" = "board") {
  const acts: SalesActions = { createLead: ok(), move: ok(), markLost: ok() };
  renderWithIntl(
    <ToastProvider>
      <SalesScreen
        view={view}
        opportunities={cards}
        sites={[]}
        owners={[]}
        canWrite={canWrite}
        actions={acts}
      />
    </ToastProvider>,
  );
  return acts;
}

function renderOpportunity(
  over: Partial<OpportunityView> = {},
  canWrite = true,
  specs: ElevatorSpecView[] = [],
  newClient?: (slot: NewClientSlot) => ReactNode,
  vendorRequests: VendorRequestView[] = [],
) {
  const acts: OpportunityActions = {
    update: ok(),
    qualify: ok(),
    markLost: ok(),
    reopen: ok(),
    addSpec: ok(),
    updateSpec: ok(),
    removeSpec: ok(),
    attach: ok(),
  };
  renderWithIntl(
    <ToastProvider>
      <OpportunityScreen
        opportunity={opportunity(over)}
        tab="overview"
        specs={specs}
        vendorRequests={vendorRequests}
        files={[]}
        history={[]}
        sites={[]}
        owners={[]}
        canWrite={canWrite}
        actions={acts}
        newClient={newClient}
      />
    </ToastProvider>,
  );
  return acts;
}

describe("SalesScreen", () => {
  beforeEach(() => {
    cleanup();
    search.current = new URLSearchParams();
  });

  it("opens the list filtered by the overview's link: stage, source and created since", () => {
    search.current = new URLSearchParams(
      "f.stage=lead,qualified&f.source=phone&f.created=2026-11-14..",
    );
    renderBoard(
      false,
      [
        card(),
        card({ id: "c2", number: "OP-0002", stage: "offer" }),
        card({ id: "c3", number: "OP-0003", source: "tender" }),
        card({ id: "c4", number: "OP-0004", createdOn: "2026-11-13" }),
        card({ id: "c5", number: "OP-0005", source: null }),
      ],
      "list",
    );
    expect(screen.getAllByText("OP-0001").length).toBeGreaterThan(0);
    for (const n of ["OP-0002", "OP-0003", "OP-0004", "OP-0005"]) {
      expect(screen.queryByText(n)).toBeNull();
    }
  });

  it("shows cards in their columns and New Lead only to writers", () => {
    renderBoard(false, [card(), card({ id: "c2", number: "OP-0002", stage: "lost" })]);
    const board = screen.getByRole("region", { name: "Opportunities by stage" });
    expect(within(board).getByText(/OP-0001/)).toBeTruthy();
    expect(within(board).getByText(/OP-0002/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New Lead" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Move OP-0001/ })).toBeNull();
  });

  it("moves a card with the column it was seen in, and asks for a reason before Lost", async () => {
    const acts = renderBoard(true);
    expect(screen.getByRole("button", { name: "New Lead" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /^Move OP-0001/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Move to Offer" }));
    expect(acts.move).toHaveBeenLastCalledWith({
      id: ID,
      from: "qualified",
      stage: "offer",
      position: 0,
    });

    await userEvent.click(screen.getByRole("button", { name: /^Move OP-0001/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Move to Lost" }));
    const dialog = await screen.findByRole("dialog", { name: "Mark Lost" });
    expect(within(dialog).getByText(/OP-0001 moves to Lost/)).toBeTruthy();
    await userEvent.type(within(dialog).getByRole("textbox"), "Chose a competitor");
    await userEvent.click(within(dialog).getByRole("button", { name: "Mark Lost" }));
    expect(acts.markLost).toHaveBeenCalledWith({ id: ID, reason: "Chose a competitor" });
  });

  it("New Lead: the prospect has no '(optional)' mark and an empty lead says what is missing", async () => {
    const acts = renderBoard(true);
    await userEvent.click(screen.getByRole("button", { name: "New Lead" }));
    const drawer = await screen.findByRole("dialog", { name: "New Lead" });
    const applicant = within(drawer).getByText("Prospect").closest("label");
    expect(applicant?.textContent).not.toMatch(/optional/i);
    await userEvent.type(within(drawer).getByRole("textbox", { name: /^Title/ }), "Lift for bl. 3");
    await userEvent.click(within(drawer).getByRole("button", { name: "Save" }));
    expect(
      await within(drawer).findByText("Enter the prospect or choose a client and building"),
    ).toBeTruthy();
    expect(acts.createLead).not.toHaveBeenCalled();
  });

  it("New Lead: a prospect needs a phone or an email, and the title may stay empty", async () => {
    const acts = renderBoard(true);
    await userEvent.click(screen.getByRole("button", { name: "New Lead" }));
    const drawer = await screen.findByRole("dialog", { name: "New Lead" });
    const title = within(drawer).getByText("Title").closest("label");
    expect(title?.textContent).toMatch(/optional/i);
    await userEvent.type(within(drawer).getByRole("textbox", { name: /^Prospect/ }), "Ion Popescu");
    await userEvent.click(within(drawer).getByRole("button", { name: "Save" }));
    expect(await within(drawer).findByText("Enter a phone or an email")).toBeTruthy();
    expect(acts.createLead).not.toHaveBeenCalled();
  });

  it("leaves Won out of the move menu (won only by an approved offer)", async () => {
    renderBoard(true);
    await userEvent.click(screen.getByRole("button", { name: /^Move OP-0001/ }));
    expect(await screen.findByRole("menuitem", { name: "Move to Offer" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Move to Won" })).toBeNull();
  });

  it("keeps the card in place and the dialog open when Mark Lost fails", async () => {
    const acts = renderBoard(true);
    acts.markLost = vi.fn(async () => ({
      ok: false as const,
      problem: { type: "about:blank", title: "Conflict", status: 409, code: "opportunity_closed" },
    })) as never;
    cleanup();
    renderWithIntl(
      <ToastProvider>
        <SalesScreen
          view="board"
          opportunities={[card()]}
          sites={[]}
          owners={[]}
          canWrite
          actions={acts}
        />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: /^Move OP-0001/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Move to Lost" }));
    // The modal hides the page from the accessibility tree; the card is still in Qualified.
    const qualified = [
      ...document.querySelectorAll<HTMLElement>("[data-slot=kanban-board] [role=group]"),
    ].find((g) => g.textContent?.startsWith("Qualified"));
    expect(qualified?.textContent ?? "").toContain("OP-0001");
    expect(screen.queryByText(/back in its place/)).toBeNull();
    const dialog = await screen.findByRole("dialog", { name: "Mark Lost" });
    await userEvent.type(within(dialog).getByRole("textbox"), "Chose a competitor");
    await userEvent.click(within(dialog).getByRole("button", { name: "Mark Lost" }));
    expect(acts.markLost).toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Mark Lost" })).toBeTruthy();
  });
});

describe("OpportunityScreen", () => {
  beforeEach(cleanup);

  it("offers Qualify on a lead and hides actions from readers", () => {
    renderOpportunity({}, false);
    expect(screen.queryByRole("button", { name: "Qualify" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Request Specification" })).toBeNull();
    cleanup();
    renderOpportunity();
    expect(screen.getByRole("button", { name: "Qualify" })).toBeTruthy();
    expect(screen.getByText("+37369123456")).toBeTruthy();
  });

  it("Qualify offers Add New Client, handing the form the lead's prospect", async () => {
    renderOpportunity();
    await userEvent.click(screen.getByRole("button", { name: "Qualify" }));
    let drawer = await screen.findByRole("dialog", { name: "Qualify" });
    expect(within(drawer).queryByRole("button", { name: "Add New Client" })).toBeNull();
    cleanup();

    const slot = vi.fn((s: NewClientSlot) => <p>new client form for {s.prospect.name}</p>);
    renderOpportunity({}, true, [], slot);
    await userEvent.click(screen.getByRole("button", { name: "Qualify" }));
    drawer = await screen.findByRole("dialog", { name: "Qualify" });
    await userEvent.click(within(drawer).getByRole("button", { name: "Add New Client" }));
    expect(await screen.findByText(/^new client form for/)).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Qualify" })).toBeNull();
    expect(slot).toHaveBeenLastCalledWith(
      expect.objectContaining({
        opportunityId: ID,
        version: 1,
        prospect: { name: "Dacia 12 Association", phone: "+37369123456", email: null },
      }),
    );
  });

  it("shows the client's elevator specification and removes a block after confirming", async () => {
    const acts = renderOpportunity({ stage: "specification" }, true, [spec()]);
    expect(screen.getByText("Design Approved")).toBeTruthy();
    const list = screen.getByRole("list", { name: "Elevator Specification" });
    expect(within(list).getByText("2 × Passenger")).toBeTruthy();
    expect(within(list).getByText("1.6 m/s")).toBeTruthy();
    expect(within(list).getByText("1700 × 1800 mm")).toBeTruthy();
    expect(within(list).getByText("Machine-Room-Less")).toBeTruthy();
    // Empty fields are left out, not shown as dashes.
    expect(within(list).queryByText("Pit Depth")).toBeNull();
    await userEvent.click(within(list).getByRole("button", { name: "Remove 2 × Passenger" }));
    const dialog = await screen.findByRole("dialog", { name: "Remove" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    expect(acts.removeSpec).toHaveBeenCalledWith({ id: spec().id });
  });

  it("adds a block from the form with the opportunity's id", async () => {
    const acts = renderOpportunity({ stage: "qualified" });
    expect(screen.getByText("No specification yet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Request Specification" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Add Elevator" }));
    const drawer = await screen.findByRole("dialog", { name: "Add Elevator" });
    await userEvent.type(within(drawer).getByRole("textbox", { name: /^Speed/ }), "1,6");
    await userEvent.click(within(drawer).getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(acts.addSpec).toHaveBeenCalled());
    expect(vi.mocked(acts.addSpec).mock.calls[0]![0]).toMatchObject({
      opportunityId: ID,
      quantity: 1,
      kind: "passenger",
      speed: "1.6",
    });
  });

  it("lists earlier vendor requests read only, and Reopen on a lost opportunity", () => {
    renderOpportunity({ stage: "lost", lostReason: "No budget" }, true, [], undefined, [request()]);
    expect(screen.getByText("Lost: No budget")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reopen" })).toBeTruthy();
    const earlier = screen.getByRole("list", { name: "Earlier Vendor Requests" });
    expect(within(earlier).getByText("Vendor A")).toBeTruthy();
    expect(within(earlier).getByText("spec.pdf")).toBeTruthy();
    expect(within(earlier).queryByRole("button")).toBeNull();
    expect(screen.queryByRole("button", { name: "Add Elevator" })).toBeNull();
  });
});
