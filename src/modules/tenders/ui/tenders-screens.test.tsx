import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { TenderScreen } from "./tender-screen";
import { TenderSettingsScreen, type TenderSettingsView } from "./tender-settings-screen";
import { TendersScreen } from "./tenders-screen";
import { mtenderUrl, type TenderDetailView, type TenderRowView } from "./view";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/procurement/tenders",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const ID = "0194f1c2-0000-7000-8000-000000000001";
const OCID = "ocds-b3wdp1-MD-1796914483022";
const ok = () =>
  vi.fn<(values: unknown) => Promise<{ ok: true; data: null }>>(async () => ({
    ok: true,
    data: null,
  }));

const row = (over: Partial<TenderRowView> = {}): TenderRowView => ({
  id: ID,
  ocid: OCID,
  title: "Servicii de deservire tehnică a ascensoarelor",
  buyer: "Primăria Bălți",
  region: "Bălți",
  valueBani: "12000000",
  currency: "MDL",
  cpv: "50750000-7",
  bidDeadline: "2026-12-29T10:00:00Z",
  decision: "suggested",
  declineReason: null,
  bidStatus: null,
  lead: null,
  ...over,
});

const detail = (over: Partial<TenderDetailView> = {}): TenderDetailView => {
  const base: Omit<TenderRowView, "lead"> & { lead?: string | null } = row();
  delete base.lead;
  return {
    ...(base as Omit<TenderRowView, "lead">),
    version: 1,
    description: null,
    buyerIdno: "1007601001234",
    procurementMethod: "open",
    sourceStatus: "active / tendering",
    enquiryDeadline: null,
    publishedAt: "2026-12-18T08:00:00Z",
    open: true,
    matchedCpv: ["50750000-7"],
    matchedKeywords: ["ascensoar*"],
    decisionNote: null,
    decidedBy: null,
    decidedAt: null,
    lots: [{ id: "lot-1", title: "Lot 1: Bălți", valueBani: "12000000", currency: "MDL" }],
    items: [{ description: "Deservire ascensoare", cpv: "50750000-7" }],
    documents: [{ title: "Caiet de sarcini", url: "https://storage.mtender.gov.md/get/abc" }],
    awards: [],
    platforms: ["achizitii.md", "Other"],
    participation: null,
    ...over,
  };
};

describe("TendersScreen", () => {
  beforeEach(cleanup);

  it("lists the tab with counts, days left and a link to MTender", () => {
    renderWithIntl(
      <ToastProvider>
        <TendersScreen
          tab="suggestions"
          rows={[row()]}
          counts={{ suggestions: 1, participating: 2, declined: 0, closed: 5 }}
          limit={200}
          now="2026-12-19T10:00:00Z"
          canSettings={false}
        />
      </ToastProvider>,
    );
    expect(screen.getAllByText(row().title).length).toBeGreaterThan(0);
    expect(screen.getAllByText("10 days left").length).toBeGreaterThan(0);
    expect(screen.getByRole("tab", { name: /Participating/ }).textContent).toContain("2");
    const link = screen.getAllByRole("link", { name: `Open ${row().title} on MTender` })[0]!;
    expect(link.getAttribute("href")).toBe(mtenderUrl(OCID));
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(screen.queryByRole("link", { name: "Tender Settings" })).toBeNull();
  });

  it("explains an empty tab", () => {
    renderWithIntl(
      <ToastProvider>
        <TendersScreen
          tab="suggestions"
          rows={[]}
          counts={{ suggestions: 0, participating: 0, declined: 0, closed: 0 }}
          limit={200}
          now="2026-12-19T10:00:00Z"
          canSettings
        />
      </ToastProvider>,
    );
    expect(screen.getByText("No open suggestions")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Tender Settings" })).toBeTruthy();
  });
});

describe("TenderScreen", () => {
  beforeEach(cleanup);

  const actions = () => ({ decide: ok(), participation: ok() });

  it("shows decisions only to who may decide", () => {
    const { rerender } = renderWithIntl(
      <ToastProvider>
        <TenderScreen
          tender={detail()}
          leads={[]}
          can={{ decide: false, bid: false }}
          actions={actions()}
        />
      </ToastProvider>,
    );
    expect(screen.queryByRole("button", { name: "Participate" })).toBeNull();
    expect(screen.getByRole("link", { name: "Open on MTender" })).toBeTruthy();
    expect(screen.getByText("50750000-7, ascensoar*")).toBeTruthy();
    rerender(
      <ToastProvider>
        <TenderScreen
          tender={detail()}
          leads={[]}
          can={{ decide: true, bid: true }}
          actions={actions()}
        />
      </ToastProvider>,
    );
    expect(screen.getByRole("button", { name: "Participate" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Decline" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Fill In Participation" })).toBeNull();
  });

  it("declines with a reason", async () => {
    const a = actions();
    renderWithIntl(
      <ToastProvider>
        <TenderScreen tender={detail()} leads={[]} can={{ decide: true, bid: false }} actions={a} />
      </ToastProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Decline" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Decline" }));
    expect(a.decide).not.toHaveBeenCalled();
    await user.click(within(dialog).getByLabelText(/Reason/));
    await user.click(await screen.findByRole("option", { name: "Too far" }));
    await user.click(within(dialog).getByRole("button", { name: "Decline" }));
    await vi.waitFor(() => expect(a.decide).toHaveBeenCalled());
    expect(a.decide.mock.calls[0]![0]).toMatchObject({
      id: ID,
      version: 1,
      decision: "declined",
      reason: "too_far",
    });
  });

  it("fills in the participation with a price per lot", async () => {
    const a = actions();
    const participation: NonNullable<TenderDetailView["participation"]> = {
      version: 3,
      status: "preparing",
      leadUserId: null,
      lead: null,
      platform: null,
      guaranteeBani: null,
      guaranteeBank: null,
      guaranteeDueOn: null,
      submittedOn: null,
      suggestedOutcome: null,
      notes: null,
      questions: null,
      lots: [],
    };
    renderWithIntl(
      <ToastProvider>
        <TenderScreen
          tender={detail({ decision: "participate", bidStatus: "preparing", participation })}
          leads={[{ value: ID, label: "Ana Buyer" }]}
          can={{ decide: true, bid: true }}
          actions={a}
        />
      </ToastProvider>,
    );
    expect(screen.queryByRole("button", { name: "Participate" })).toBeNull();
    expect(screen.getByRole("button", { name: "Back to Suggestions" })).toBeTruthy();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Fill In Participation" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("group", { name: /Lot 1: Bălți/ })).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(a.participation).toHaveBeenCalled());
    expect(a.participation.mock.calls[0]![0]).toMatchObject({
      id: ID,
      version: 3,
      status: "preparing",
      lots: [{ lotId: "lot-1", vatIncluded: false }],
    });
  });

  it("opens the form with saved amounts and a lead who left", async () => {
    const LEFT = "01a28edf-8ced-7085-8d94-ee4ba43f3551";
    const a = actions();
    renderWithIntl(
      <ToastProvider>
        <TenderScreen
          tender={detail({
            decision: "participate",
            participation: {
              version: 4,
              status: "preparing",
              leadUserId: LEFT,
              lead: "Ion Left",
              platform: "e-licitatie.md",
              guaranteeBani: "150000",
              guaranteeBank: "maib",
              guaranteeDueOn: null,
              submittedOn: null,
              suggestedOutcome: null,
              notes: null,
              questions: null,
              lots: [{ lotId: "lot-1", priceBani: "9990000", vatIncluded: true }],
            },
          })}
          leads={[]}
          can={{ decide: false, bid: true }}
          actions={a}
        />
      </ToastProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Fill In Participation" }));
    const dialog = await screen.findByRole("dialog");
    // A lead who no longer works with tenders stays, named, until changed.
    expect(within(dialog).getByText("Ion Left (no longer works with tenders)")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(a.participation).toHaveBeenCalled());
    expect(a.participation.mock.calls[0]![0]).toMatchObject({
      version: 4,
      leadUserId: LEFT,
      platform: "e-licitatie.md",
      guaranteeBani: 150_000n,
      lots: [{ lotId: "lot-1", priceBani: 9_990_000n, vatIncluded: true }],
    });
  });

  it("can't be sent back once the bid is submitted", () => {
    renderWithIntl(
      <ToastProvider>
        <TenderScreen
          tender={detail({
            decision: "participate",
            participation: {
              version: 2,
              status: "submitted",
              leadUserId: null,
              lead: "Ana Buyer",
              platform: "achizitii.md",
              guaranteeBani: null,
              guaranteeBank: null,
              guaranteeDueOn: null,
              submittedOn: "2026-12-20",
              suggestedOutcome: "won",
              notes: null,
              questions: null,
              lots: [],
            },
          })}
          leads={[]}
          can={{ decide: true, bid: true }}
          actions={actions()}
        />
      </ToastProvider>,
    );
    expect(screen.queryByRole("button", { name: "Back to Suggestions" })).toBeNull();
    expect(screen.getByText(/MTender shows an award to us/)).toBeTruthy();
  });
});

describe("TenderSettingsScreen", () => {
  beforeEach(cleanup);

  const settings = (over: Partial<TenderSettingsView> = {}): TenderSettingsView => ({
    version: 1,
    lookbackDays: 90,
    platforms: ["achizitii.md", "Other"],
    rules: [{ id: ID, kind: "keyword", value: "ascensor*", active: true }],
    sync: { running: false, lastOkAt: null, finishedAt: null, lastError: null, counts: null },
    feedOn: true,
    ...over,
  });
  const actions = () => ({ update: ok(), addRule: ok(), setRuleActive: ok(), runNow: ok() });

  it("switches a rule off and runs now", async () => {
    const a = actions();
    renderWithIntl(
      <ToastProvider>
        <TenderSettingsScreen settings={settings()} actions={a} />
      </ToastProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("switch", { name: "Use ascensor*" })[0]!);
    await vi.waitFor(() => expect(a.setRuleActive).toHaveBeenCalledWith({ id: ID, active: false }));
    await user.click(screen.getByRole("button", { name: "Run Now" }));
    await vi.waitFor(() => expect(a.runNow).toHaveBeenCalled());
  });

  it("saves platforms written one per line", async () => {
    const a = actions();
    renderWithIntl(
      <ToastProvider>
        <TenderSettingsScreen settings={settings()} actions={a} />
      </ToastProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog");
    const box = within(dialog).getByRole("textbox", { name: /Bid Platforms/ });
    await user.clear(box);
    await user.type(box, "achizitii.md{Enter}e-licitatie.md{Enter}");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(a.update).toHaveBeenCalled());
    expect(a.update.mock.calls[0]![0]).toMatchObject({
      version: 1,
      lookbackDays: 90,
      platforms: ["achizitii.md", "e-licitatie.md"],
    });
  });

  it("says when the feed is off or a read failed", () => {
    renderWithIntl(
      <ToastProvider>
        <TenderSettingsScreen
          settings={settings({
            feedOn: false,
            sync: {
              running: false,
              lastOkAt: null,
              finishedAt: null,
              lastError: "HTTP 503",
              counts: null,
            },
          })}
          actions={actions()}
        />
      </ToastProvider>,
    );
    expect(screen.getByText(/switched off on this server/)).toBeTruthy();
    expect(screen.getByText("HTTP 503")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Run Now" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});
