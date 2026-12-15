import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { type OfferActions, OffersPanel, type OfferView } from "./offers-panel";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/sales/opportunities/x",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const ok = () =>
  vi.fn<(values: unknown) => Promise<{ ok: true; data: undefined }>>(async () => ({
    ok: true as const,
    data: undefined,
  }));
const OPP = "0194f1c2-0000-7000-8000-000000000001";
const OFFER = "0194f1c2-0000-7000-8000-000000000002";
const VAT = { ruleId: "r", treatment: "standard" as const, rateBp: 2000 };

const offer = (over: Partial<OfferView> = {}): OfferView => ({
  id: OFFER,
  number: "OF-0001",
  version: 1,
  status: "draft",
  revision: 2,
  validUntil: "2027-01-12",
  notes: null,
  lines: [
    {
      description: "Elevator 630 kg",
      quantity: "1.000",
      unit: "pcs",
      unitPriceBani: 45_000_000n,
      netBani: 0n,
      vatBani: 0n,
    },
  ],
  netBani: null,
  vatBani: null,
  grossBani: null,
  submittedAt: null,
  submittedBy: null,
  decidedAt: null,
  decidedBy: null,
  decisionNote: null,
  pdf: null,
  contract: null,
  ...over,
});

const actions = (): OfferActions => ({
  draft: ok(),
  update: ok(),
  submit: ok(),
  approve: ok(),
  return: ok(),
});

function renderPanel(props: Partial<Parameters<typeof OffersPanel>[0]> = {}) {
  const a = actions();
  renderWithIntl(
    <ToastProvider>
      <OffersPanel
        opportunityId={OPP}
        offers={[offer()]}
        vat={VAT}
        canDraft
        canWrite
        canApprove={false}
        actions={a}
        {...props}
      />
    </ToastProvider>,
  );
  return a;
}

describe("OffersPanel", () => {
  beforeEach(cleanup);

  it("shows a draft with live totals including VAT, and submits it with its revision", async () => {
    const a = renderPanel();
    const table = screen.getByRole("table", { name: "Lines" });
    expect(within(table).getByText("Elevator 630 kg")).toBeInTheDocument();
    // 450 000,00 net + 90 000,00 VAT = 540 000,00.
    expect(within(table).getByText(/540\s000,00/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New Offer" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Submit for Approval" }));
    const dialog = await screen.findByRole("dialog", { name: "Submit for Approval" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Submit for Approval" }));
    expect(a.submit).toHaveBeenCalledWith({ id: OFFER, revision: 2 });
  });

  it("offers the next version after a return, and only approvers see Approve", async () => {
    const a = renderPanel({
      offers: [
        offer({
          status: "returned",
          netBani: 45_000_000n,
          vatBani: 9_000_000n,
          grossBani: 54_000_000n,
          submittedAt: "2026-12-13T09:00:00Z",
          decidedAt: "2026-12-13T10:00:00Z",
          decidedBy: "Max Manager",
          decisionNote: "Discount the rails",
        }),
      ],
    });
    expect(screen.getByText(/Discount the rails/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next Version" }));
    expect(a.draft).toHaveBeenCalledWith({ opportunityId: OPP });
  });

  it("lets an approver return a submitted offer with a note", async () => {
    const a = renderPanel({
      canWrite: false,
      canDraft: false,
      canApprove: true,
      offers: [
        offer({
          status: "submitted",
          netBani: 45_000_000n,
          vatBani: 9_000_000n,
          grossBani: 54_000_000n,
          submittedAt: "2026-12-13T09:00:00Z",
          submittedBy: "Ana Sales",
        }),
      ],
    });
    expect(screen.getByText(/The PDF is being prepared/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Return" }));
    const dialog = await screen.findByRole("dialog", { name: "Return" });
    await userEvent.type(within(dialog).getByRole("textbox"), "Too expensive");
    await userEvent.click(within(dialog).getByRole("button", { name: "Return" }));
    expect(a.return).toHaveBeenCalledWith({ id: OFFER, note: "Too expensive" });
  });

  it("asks a prospect's first offer for the building type, and holds approval until a client is added", async () => {
    const a = renderPanel({ offers: [], prospect: true });
    await userEvent.click(screen.getByRole("button", { name: "New Offer" }));
    const drawer = await screen.findByRole("dialog", { name: "New Offer" });
    expect(within(drawer).getByLabelText(/Building Type/)).toBeInTheDocument();
    await userEvent.click(within(drawer).getByRole("button", { name: /Save|Create|New Offer/ }));
    expect(a.draft).toHaveBeenCalledWith(
      expect.objectContaining({ opportunityId: OPP, buildingType: "residential" }),
    );
    cleanup();
    renderPanel({
      prospect: true,
      canApprove: true,
      offers: [
        offer({
          status: "submitted",
          netBani: 45_000_000n,
          vatBani: 0n,
          grossBani: 45_000_000n,
          submittedAt: "2026-12-13T09:00:00Z",
        }),
      ],
    });
    expect(screen.getByText(/adds the client and building on the lead/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled();
  });

  it("shows an approved offer's contract and milestones", () => {
    renderPanel({
      canDraft: false,
      offers: [
        offer({
          status: "approved",
          grossBani: 54_000_000n,
          netBani: 45_000_000n,
          vatBani: 9_000_000n,
          contract: {
            status: "awaiting_registration",
            milestones: [
              {
                label: "Advance",
                amountBani: 27_000_000n,
                dueKind: "signing",
                dueStage: null,
                dueOn: null,
              },
              {
                label: "Installed",
                amountBani: 27_000_000n,
                dueKind: "stage",
                dueStage: "installation",
                dueOn: null,
              },
            ],
            projectId: "01a26d28-bedd-72ed-a188-e3af6266e134",
          },
        }),
      ],
    });
    const list = screen.getByRole("list", { name: "Payment Milestones" });
    expect(within(list).getByText(/Advance · on signing/)).toBeInTheDocument();
    expect(within(list).getByText(/Installed · after Installation/)).toBeInTheDocument();
    expect(screen.getByText("Awaiting Registration")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Project" })).toHaveAttribute(
      "href",
      "/projects/01a26d28-bedd-72ed-a188-e3af6266e134",
    );
  });
});
