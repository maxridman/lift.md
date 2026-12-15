import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { RequestScreen, type RequestDetailView } from "./request-screen";
import { RequestsCard } from "./requests-card";
import { RequestsScreen, type RequestRowView } from "./requests-screen";
import { itemsSummary } from "./view";
import { SuppliersScreen } from "./suppliers-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/procurement/requests",
  useSearchParams: () => new URLSearchParams(),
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
