import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { RequestScreen, type RequestDetailView } from "./request-screen";
import { QuotesCard, type QuotesCardProps } from "./quotes-card";
import { SafetyCard, type SafetyCardProps } from "./safety-card";
import { RequestsCard } from "./requests-card";
import { RequestsScreen, type RequestRowView } from "./requests-screen";
import { itemsSummary } from "./view";
import { SuppliersScreen } from "./suppliers-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/procurement/requests",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/ui", async (original) => ({
  ...(await original<typeof import("@/ui")>()),
  FileUploader: ({
    purpose,
    onChange,
  }: {
    purpose: string;
    onChange: (state: { fileIds: string[]; busy: boolean }) => void;
  }) => (
    <button
      type="button"
      data-purpose={purpose}
      onClick={() => onChange({ fileIds: ["0194f1c2-0000-7000-8000-000000000001"], busy: false })}
    >
      stub upload
    </button>
  ),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const ID = "0194f1c2-0000-7000-8000-000000000001";
const LINE = "0194f1c2-0000-7000-8000-0000000000a1";
const ok = () =>
  vi.fn<(values: unknown) => Promise<{ ok: true; data: null }>>(async () => ({
    ok: true,
    data: null,
  }));

const row = (over: Partial<RequestRowView> = {}): RequestRowView => ({
  id: ID,
  number: "CA-0001",
  status: "new",
  origin: "Project PRJ-0001",
  items: "Cabin +1",
  supplier: null,
  requester: "Ana Head",
  neededBy: "2026-12-20",
  createdAt: "2026-12-13T08:00:00Z",
  ...over,
});

const detail = (over: Partial<RequestDetailView> = {}): RequestDetailView => ({
  id: ID,
  number: "CA-0001",
  status: "new",
  version: 1,
  origin: "Servicing, LFT-001",
  requester: "Ana Head",
  assignee: null,
  assigneeId: null,
  referenceUrl: null,
  files: [],
  createdAt: "2026-12-13T08:00:00Z",
  neededBy: null,
  note: null,
  supplier: null,
  orderReference: null,
  orderedAt: null,
  expectedOn: null,
  receivedAt: null,
  cancelReason: null,
  lines: [{ id: LINE, name: "Contactor", code: "C-9", quantity: "2", unit: "buc", received: "0" }],
  ...over,
});

describe("RequestsScreen", () => {
  beforeEach(cleanup);

  it("lists requests of the tab and offers a new request only with the right", () => {
    const { rerender } = renderWithIntl(
      <ToastProvider>
        <RequestsScreen tab="new" rows={[row()]} limit={200} canCreate={false} create={ok()} />
      </ToastProvider>,
    );
    expect(screen.getAllByText("CA-0001").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Cabin +1").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "New Request" })).toBeNull();
    rerender(
      <ToastProvider>
        <RequestsScreen tab="ordered" rows={[]} limit={200} canCreate create={ok()} />
      </ToastProvider>,
    );
    expect(screen.getByText("Nothing is on order.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "New Request" })).toBeTruthy();
  });

  it("sends a new request with its item rows", async () => {
    const create = ok();
    renderWithIntl(
      <ToastProvider>
        <RequestsScreen tab="new" rows={[]} limit={200} canCreate create={create} />
      </ToastProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "New Request" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: /^Item/ }), "Rope");
    await user.click(within(dialog).getByRole("button", { name: "Add Item" }));
    const names = within(dialog).getAllByRole("textbox", { name: /^Item/ });
    expect(names).toHaveLength(2);
    expect(within(dialog).getByRole("group", { name: "Items" })).toBeTruthy();
    await user.type(names[1]!, "Pulley");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0]![0]).toMatchObject({
      origin: "manual",
      lines: [
        { name: "Rope", quantity: "1", unit: "buc" },
        { name: "Pulley", quantity: "1", unit: "buc" },
      ],
    });
  });
});

describe("RequestScreen", () => {
  beforeEach(cleanup);

  const actions = () => ({ order: ok(), receive: ok(), cancel: ok() });

  it("shows only what the reader may do for the status", () => {
    const { rerender } = renderWithIntl(
      <ToastProvider>
        <RequestScreen
          request={detail()}
          suppliers={[]}
          can={{ manage: false, cancel: false }}
          actions={actions()}
        />
      </ToastProvider>,
    );
    expect(screen.queryByRole("button", { name: "Mark Ordered" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel Request" })).toBeNull();
    rerender(
      <ToastProvider>
        <RequestScreen
          request={detail({ status: "received" })}
          suppliers={[]}
          can={{ manage: true, cancel: true }}
          actions={actions()}
        />
      </ToastProvider>,
    );
    expect(screen.queryByRole("button", { name: "Receive Goods" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel Request" })).toBeNull();
  });

  it("shows who buys, the item link and the part's photos (CRM revision 1, remark 2)", () => {
    renderWithIntl(
      <ToastProvider>
        <RequestScreen
          request={detail({
            assignee: "Ion Buyer",
            referenceUrl: "https://shop.example/part",
            files: [
              {
                id: "0193f1c2-0000-7000-8000-0000000000f1",
                name: "part.jpg",
                mimeType: "image/jpeg",
                sizeBytes: 1200,
              },
            ],
          })}
          suppliers={[]}
          can={{ manage: false, cancel: false }}
          actions={actions()}
        />
      </ToastProvider>,
    );
    expect(screen.getByText("Ion Buyer")).toBeTruthy();
    const link = screen.getByRole("link", { name: "https://shop.example/part" });
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(screen.getByText("part.jpg")).toBeTruthy();
  });

  it("receives what is still to come, line by line", async () => {
    const a = actions();
    renderWithIntl(
      <ToastProvider>
        <RequestScreen
          request={detail({
            status: "partially_received",
            version: 3,
            lines: [
              {
                id: LINE,
                name: "Contactor",
                code: null,
                quantity: "2",
                unit: "buc",
                received: "0.5",
              },
            ],
          })}
          suppliers={[]}
          can={{ manage: true, cancel: true }}
          actions={a}
        />
      </ToastProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Receive Goods" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Contactor · 1.5 buc still to come")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Receive Goods" }));
    await vi.waitFor(() => expect(a.receive).toHaveBeenCalled());
    expect(a.receive.mock.calls[0]![0]).toMatchObject({
      id: ID,
      version: 3,
      lines: [{ lineId: LINE, quantity: "1.5" }],
    });
  });
});

describe("QuotesCard", () => {
  beforeEach(cleanup);

  type Quote = QuotesCardProps["quotes"][number];
  const quote = (over: Partial<Quote> = {}): Quote => ({
    id: ID,
    version: 2,
    supplierId: null,
    sellerName: "Ningbo Lift Parts",
    seller: "Ningbo Lift Parts",
    supply: "import",
    vatMode: "added",
    currency: "USD",
    fxRate: "17.000000",
    fxTyped: true,
    fxDate: "2026-12-26",
    link: "https://shop.example/board",
    toBorderMinor: 6000n,
    insuranceMinor: 0n,
    inlandBani: 0n,
    brokerBani: null,
    bankBani: 0n,
    deliveryDays: 12,
    validUntil: null,
    note: null,
    chosen: false,
    coversAll: true,
    cheapest: false,
    cost: {
      goodsBani: 170000n,
      customsBani: 272000n,
      dutyBani: 13600n,
      feeBani: 1088n,
      vatBani: 57338n,
      netBani: 286688n,
      totalBani: 344026n,
      missing: [],
      lines: [{ id: LINE, totalBani: 344026n, perUnitBani: 344026n }],
    },
    lines: [
      {
        requestLineId: LINE,
        unitPriceMinor: 10000n,
        quantity: "2.000",
        condition: "new_original",
        tariffCode: "84313100",
        origin: "china",
        dutyBp: 500,
        dutyTyped: true,
      },
    ],
    ...over,
  });
  const show = (over: Partial<QuotesCardProps> = {}) => {
    const actions = {
      create: ok(),
      update: ok(),
      withdraw: ok(),
      choose: ok(),
      paid: ok(),
      rate: ok(),
    };
    renderWithIntl(
      <ToastProvider>
        <QuotesCard
          requestId={ID}
          today="2026-12-26"
          items={[{ id: LINE, name: "Door board", code: null, quantity: "2.000", unit: "buc" }]}
          quotes={[quote()]}
          paidBani={null}
          rates={[]}
          suppliers={[]}
          can={{ edit: true, recordPaid: false, settings: false }}
          actions={actions}
          {...over}
        />
      </ToastProvider>,
    );
    return { actions, user: userEvent.setup() };
  };

  it("shows an incomplete cost as a minimum and names what isn't known", () => {
    show({
      quotes: [quote({ cost: { ...quote().cost, missing: ["duty", "broker"] } })],
    });
    expect(screen.getAllByText("from").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Customs Duty, Customs Broker").length).toBeGreaterThan(0);
    expect(screen.queryByText("Cheapest")).toBeNull();
  });

  it("leaves unknown costs out of the breakdown instead of showing 0,00", async () => {
    const { user } = show({
      quotes: [
        quote({
          toBorderMinor: null,
          insuranceMinor: null,
          cost: {
            ...quote().cost,
            customsBani: 170000n,
            dutyBani: 0n,
            feeBani: 0n,
            missing: ["toBorder", "insurance", "duty", "procedureFee"],
          },
        }),
      ],
    });
    await user.click(screen.getAllByRole("button", { name: /^Breakdown/ })[0]!);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Delivered Cost, At Least")).toBeTruthy();
    const terms = within(dialog)
      .getAllByRole("term")
      .map((e) => e.textContent);
    expect(terms).toContain("Goods");
    expect(terms).not.toContain("Customs Duty");
    expect(terms).not.toContain("Delivery To The Border and Insurance");
  });

  it("offers a reader no changes", () => {
    show({ can: { edit: false, recordPaid: false, settings: false } });
    for (const name of [/^Add Quote/, /^Edit/, /^Remove/, /^Choose/, /^Import Rates/, /^Amount/]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    expect(screen.getAllByRole("button", { name: /^Breakdown/ }).length).toBeGreaterThan(0);
  });

  it("chooses a quote; a chosen one can only be released, a partial one not chosen", async () => {
    const { actions, user } = show();
    await user.click(screen.getAllByRole("button", { name: "Choose: Ningbo Lift Parts" })[0]!);
    await vi.waitFor(() =>
      expect(actions.choose).toHaveBeenCalledWith({ id: ID, version: 2, chosen: true }),
    );
    cleanup();
    show({ quotes: [quote({ chosen: true })] });
    expect(screen.queryByRole("button", { name: /^Edit/ })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Undo Choice" }).length).toBeGreaterThan(0);
    cleanup();
    show({ quotes: [quote({ coversAll: false })] });
    expect(screen.queryByRole("button", { name: /^Choose/ })).toBeNull();
  });

  it("shows how the delivered cost is made up", async () => {
    const { user } = show();
    await user.click(screen.getAllByRole("button", { name: /^Breakdown/ })[0]!);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Customs Procedure Fee")).toBeTruthy();
    expect(within(dialog).queryByText("Customs Broker")).toBeNull(); // not known, so not 0,00
    expect(within(dialog).getByText("100,00 USD")).toBeTruthy();
    const link = within(dialog).getByRole("link", { name: "https://shop.example/board" });
    expect(link.getAttribute("rel")).toContain("noopener");
  });

  it("sends an edited quote as it was, amounts exact and unknown costs still unknown", async () => {
    const { actions, user } = show();
    await user.click(screen.getAllByRole("button", { name: /^Edit/ })[0]!);
    const dialog = await screen.findByRole("dialog");
    const price = within(dialog).getByRole("textbox", { name: /^Price Per Unit/ });
    await user.clear(price);
    await user.type(price, "99,50");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(actions.update).toHaveBeenCalled());
    expect(actions.update.mock.calls[0]![0]).toMatchObject({
      id: ID,
      version: 2,
      sellerName: "Ningbo Lift Parts",
      fxRate: "17",
      toBorder: 6000n,
      brokerBani: null,
      lines: [{ requestLineId: LINE, unitPrice: 9950n, quantity: "2", duty: 500 }],
    });
  });

  it("asks for a seller and a rate before sending a new quote", async () => {
    const { actions, user } = show({ quotes: [] });
    await user.click(screen.getByRole("button", { name: "Add Quote" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: /^Price Per Unit/ }), "100");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(
      await within(dialog).findByText("Pick a supplier or type a seller, not both"),
    ).toBeTruthy();
    expect(actions.create).not.toHaveBeenCalled();
    await user.type(
      within(dialog).getByRole("textbox", { name: /^Seller Not In Suppliers/ }),
      "Shop",
    );
    await user.type(within(dialog).getByRole("textbox", { name: /^Exchange Rate/ }), "17,5");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(actions.create).toHaveBeenCalled());
    expect(actions.create.mock.calls[0]![0]).toMatchObject({
      requestId: ID,
      sellerName: "Shop",
      currency: "USD",
      fxRate: "17.5",
      toBorder: null,
    });
  });

  it("saves after switching to Moldova, whatever was typed in the fields now hidden", async () => {
    const { actions, user } = show();
    await user.click(screen.getAllByRole("button", { name: /^Edit/ })[0]!);
    const dialog = await screen.findByRole("dialog");
    const code = within(dialog).getByRole("textbox", { name: /^Tariff Code/ });
    await user.clear(code);
    await user.type(code, "84");
    await user.click(within(dialog).getByRole("combobox", { name: /^Where From/ }));
    await user.click(await screen.findByRole("option", { name: "Moldova" }));
    expect(within(dialog).queryByRole("textbox", { name: /^Tariff Code/ })).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(actions.update).toHaveBeenCalled());
    expect(actions.update.mock.calls[0]![0]).toMatchObject({
      supply: "domestic",
      toBorder: null,
      lines: [{ tariffCode: null, origin: null, duty: null, unitPrice: 10000n }],
    });
  });

  it("adds an import rate as a percentage", async () => {
    const { actions, user } = show({ can: { edit: false, recordPaid: false, settings: true } });
    await user.click(screen.getByRole("button", { name: "Import Rates" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: /^Tariff Code/ }), "8431 31");
    await user.type(within(dialog).getByRole("textbox", { name: /^Rate, %/ }), "0,4");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(actions.rate).toHaveBeenCalled());
    expect(actions.rate.mock.calls[0]![0]).toMatchObject({
      kind: "duty",
      tariffCode: "843131",
      rate: 40,
      effectiveFrom: "2026-12-26",
    });
  });
});

describe("SuppliersScreen and RequestsCard", () => {
  beforeEach(cleanup);

  it("hides supplier changes without procurement.manage", () => {
    renderWithIntl(
      <ToastProvider>
        <SuppliersScreen
          suppliers={[
            {
              id: ID,
              name: "Lift Parts SRL",
              idno: null,
              phone: null,
              email: null,
              note: null,
              version: 1,
              archived: false,
            },
          ]}
          canManage={false}
          actions={{ create: ok(), update: ok(), archive: ok() }}
        />
      </ToastProvider>,
    );
    expect(screen.getAllByText("Lift Parts SRL").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "New Supplier" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Archive" })).toBeNull();
  });

  it("links request numbers only for procurement readers", () => {
    const requests = [{ id: ID, number: "CA-0007", status: "ordered" as const, summary: "Cabin" }];
    const { rerender } = renderWithIntl(<RequestsCard requests={requests} linked />);
    expect(screen.getByRole("link", { name: "CA-0007" }).getAttribute("href")).toContain(
      `/procurement/requests/${ID}`,
    );
    rerender(<RequestsCard requests={requests} linked={false} />);
    expect(screen.queryByRole("link", { name: "CA-0007" })).toBeNull();
    expect(screen.getByText("Ordered")).toBeTruthy();
  });

  it("summarizes items language-neutrally", () => {
    expect(itemsSummary("Cabin", 1)).toBe("Cabin");
    expect(itemsSummary("Cabin", 3)).toBe("Cabin +2");
  });
});

describe("SafetyCard", () => {
  beforeEach(cleanup);
  const certificate = { id: ID, name: "CE lock.pdf", mimeType: "application/pdf", sizeBytes: 10 };
  const show = (over: Partial<SafetyCardProps> = {}) => {
    const actions = { kind: ok(), attach: ok(), remove: ok() };
    renderWithIntl(
      <ToastProvider>
        <SafetyCard
          request={{ id: ID, version: 3 }}
          lines={[{ id: LINE, name: "Landing door lock", safetyKind: null, certificates: [] }]}
          can={{ answer: true, attach: true }}
          actions={actions}
          {...over}
        />
      </ToastProvider>,
    );
    return { actions, user: userEvent.setup() };
  };

  it("asks about an item whose name looks like a safety part, with the likely answer filled in", async () => {
    const { actions, user } = show();
    expect(screen.getByText("Needs an Answer")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Add Declaration/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: /^Safety Part\?/ }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(actions.kind).toHaveBeenCalled());
    expect(actions.kind.mock.calls[0]![0]).toMatchObject({
      id: ID,
      version: 3,
      lineId: LINE,
      kind: "door_lock",
    });
  });

  it("says when the declaration is missing, and removes one only after asking", async () => {
    const part = { id: LINE, name: "OL35", safetyKind: "overspeed_governor" as const };
    show({ lines: [{ ...part, certificates: [] }] });
    expect(screen.getByText("No Declaration")).toBeTruthy();
    cleanup();
    const { actions, user } = show({ lines: [{ ...part, certificates: [certificate] }] });
    expect(screen.queryByText("No Declaration")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Remove CE lock.pdf" }));
    expect(actions.remove).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    await vi.waitFor(() =>
      expect(actions.remove).toHaveBeenCalledWith({
        id: ID,
        version: 3,
        lineId: LINE,
        fileId: ID,
      }),
    );
  });

  it("attaches a declaration once its upload is done", async () => {
    const { actions, user } = show({
      lines: [{ id: LINE, name: "OL35", safetyKind: "overspeed_governor", certificates: [] }],
    });
    await user.click(screen.getByRole("button", { name: /^Add Declaration/ }));
    const dialog = await screen.findByRole("dialog");
    const save = within(dialog).getByRole<HTMLButtonElement>("button", { name: "Save" });
    expect(save.disabled).toBe(true);
    await user.click(within(dialog).getByRole("button", { name: "stub upload" }));
    await user.click(save);
    await vi.waitFor(() =>
      expect(actions.attach).toHaveBeenCalledWith({
        id: ID,
        version: 3,
        lineId: LINE,
        fileIds: [ID],
      }),
    );
  });

  it("shows a reader only the safety parts, without buttons", () => {
    const can = { answer: false, attach: false };
    show({ can });
    expect(screen.queryByText("Safety Parts")).toBeNull();
    cleanup();
    show({
      can,
      lines: [
        { id: LINE, name: "OL35", safetyKind: "overspeed_governor", certificates: [certificate] },
        { id: ID, name: "Glue", safetyKind: "none", certificates: [] },
      ],
    });
    expect(screen.getByRole("link", { name: /CE lock\.pdf/ })).toBeTruthy();
    expect(screen.queryByText("Glue")).toBeNull();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});

describe("QuotesCard, bought before", () => {
  beforeEach(cleanup);

  it("prefers what was really paid to the quote", () => {
    const previous = {
      requestLineId: LINE,
      requestId: ID,
      number: "CA-0007",
      orderedAt: new Date("2026-11-02T09:00:00Z"),
      seller: "Lift Parts",
      perUnitBani: 10000n,
      atLeast: true,
      paidPerUnitBani: null,
    };
    const action = ok();
    renderWithIntl(
      <ToastProvider>
        <QuotesCard
          requestId={ID}
          today="2026-12-26"
          items={[{ id: LINE, name: "Inverter", code: null, quantity: "1", unit: "buc" }]}
          quotes={[]}
          previous={[previous, { ...previous, requestId: LINE, paidPerUnitBani: 12500n }]}
          paidBani={null}
          rates={[]}
          suppliers={[]}
          can={{ edit: false, recordPaid: false, settings: false }}
          actions={{
            create: action,
            update: action,
            withdraw: action,
            choose: action,
            paid: action,
            rate: action,
          }}
        />
      </ToastProvider>,
    );
    const [quoted, paid] = within(
      screen.getByRole("region", { name: "Bought Before" }),
    ).getAllByRole("listitem");
    expect(quoted!.textContent).toMatch(/from 100[.,]00.*by the quote/);
    expect(paid!.textContent).toMatch(/paid 125[.,]00/);
  });
});
