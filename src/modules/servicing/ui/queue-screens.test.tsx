import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { QueuedIdle, QueuedPart } from "../service/queues";
import { IdleQueueScreen, PartsQueueScreen } from "./queue-screens";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/servicing/idle-periods",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const ELEVATOR = "0193f1c2-0000-7000-8000-000000000001";
const idle = (over: Partial<QueuedIdle> = {}): QueuedIdle => ({
  id: "0193f1c2-0000-7000-8000-0000000000a1",
  elevatorId: ELEVATOR,
  from: "2026-12-01",
  until: null,
  reason: "breakdown",
  affectsFee: true,
  note: null,
  reportedAt: "2026-12-01T08:00:00Z",
  ...over,
});
const elevators = {
  [ELEVATOR]: { internalCode: "L-001", address: "str. Test 1", clientName: null },
};
const actions = { confirm: vi.fn(), reject: vi.fn() };

describe("IdleQueueScreen", () => {
  beforeEach(cleanup);

  it("shows To Confirm and Stopped Now side by side, with buttons only on stops to confirm", () => {
    renderWithIntl(
      <ToastProvider>
        <IdleQueueScreen
          items={[idle()]}
          ongoing={[idle({ id: "0193f1c2-0000-7000-8000-0000000000a2" })]}
          elevators={elevators}
          canConfirm
          actions={actions}
        />
      </ToastProvider>,
    );
    expect(screen.queryByRole("tab")).toBeNull();
    const toConfirm = screen.getByRole("region", { name: /To Confirm/ });
    const stopped = screen.getByRole("region", { name: /Stopped Now/ });
    expect(within(toConfirm).getByText("L-001")).toBeTruthy();
    expect(within(toConfirm).getByRole("button", { name: "Confirm" })).toBeTruthy();
    expect(within(stopped).getByText("L-001")).toBeTruthy();
    expect(within(stopped).queryByRole("button", { name: "Confirm" })).toBeNull();
    expect(stopped.id).toBe("stopped-now");
    expect(screen.queryByText(/Confirming them is for/)).toBeNull();
  });

  it("puts a stopped lift back in service from Stopped Now, with a date and a note", async () => {
    const end = vi.fn().mockResolvedValue({ ok: true, data: undefined });
    const stoppedToday = "0193f1c2-0000-7000-8000-0000000000a3";
    renderWithIntl(
      <ToastProvider>
        <IdleQueueScreen
          items={[]}
          ongoing={[
            idle({ id: "0193f1c2-0000-7000-8000-0000000000a2" }),
            idle({ id: stoppedToday, from: "2026-12-14" }),
          ]}
          elevators={elevators}
          canConfirm
          today="2026-12-14"
          actions={{ ...actions, end }}
        />
      </ToastProvider>,
    );
    const stopped = screen.getByRole("region", { name: /Stopped Now/ });
    const buttons = within(stopped).getAllByRole("button", { name: "Back in service" });
    expect(buttons).toHaveLength(2);

    await userEvent.click(buttons[0]!);
    const drawer = await screen.findByRole("dialog");
    expect(within(drawer).getByRole("textbox", { name: /Back in service on/ })).toBeTruthy();
    await userEvent.type(
      within(drawer).getByRole("textbox", { name: /Note/ }),
      "Contactor replaced",
    );
    await userEvent.click(within(drawer).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(end).toHaveBeenCalledWith(
        expect.objectContaining({
          idlePeriodId: "0193f1c2-0000-7000-8000-0000000000a2",
          returnedOn: "2026-12-14",
          note: "Contactor replaced",
        }),
      ),
    );
  });

  it("offers Back in service only to whoever may confirm", () => {
    renderWithIntl(
      <ToastProvider>
        <IdleQueueScreen
          items={[]}
          ongoing={[idle()]}
          elevators={elevators}
          canConfirm={false}
          today="2026-12-14"
          actions={{ ...actions, end: vi.fn() }}
        />
      </ToastProvider>,
    );
    expect(screen.queryByRole("button", { name: "Back in service" })).toBeNull();
  });

  it("tells a viewer who may confirm instead of showing no buttons", () => {
    renderWithIntl(
      <ToastProvider>
        <IdleQueueScreen
          items={[idle()]}
          elevators={elevators}
          canConfirm={false}
          actions={actions}
        />
      </ToastProvider>,
    );
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
    expect(screen.getByText(/Confirming them is for the Head of Servicing/)).toBeTruthy();
  });
});

describe("IdleQueueScreen stop state choice (revise_2: Broken or Out of Service)", () => {
  beforeEach(cleanup);

  it("lets the Head of Servicing pick Broken or Out of Service on every stop and sends the change", async () => {
    const setBilling = vi.fn().mockResolvedValue({ ok: true, data: undefined });
    renderWithIntl(
      <ToastProvider>
        <IdleQueueScreen
          items={[idle()]}
          ongoing={[idle({ id: "0193f1c2-0000-7000-8000-0000000000a2", affectsFee: false })]}
          elevators={elevators}
          canConfirm
          actions={{ ...actions, setBilling }}
        />
      </ToastProvider>,
    );
    const groups = screen.getAllByRole("radiogroup", { name: /State of the stop of L-001/ });
    expect(groups).toHaveLength(2);
    const broken = (g: HTMLElement) => within(g).getByRole("radio", { name: /Broken/ });
    const out = (g: HTMLElement) => within(g).getByRole("radio", { name: /Out of Service/ });
    expect(broken(groups[0]!).getAttribute("aria-checked")).toBe("true");
    expect(out(groups[1]!).getAttribute("aria-checked")).toBe("true");
    // The choice shows the state, so the "Fee unchanged" badge is not repeated.
    expect(screen.queryByText("Fee unchanged")).toBeNull();
    await userEvent.click(out(groups[0]!));
    await waitFor(() =>
      expect(setBilling).toHaveBeenCalledWith({
        idlePeriodId: "0193f1c2-0000-7000-8000-0000000000a1",
        excluded: false,
      }),
    );
  });

  it("shows no state choice to a viewer", () => {
    renderWithIntl(
      <ToastProvider>
        <IdleQueueScreen
          items={[idle({ affectsFee: false })]}
          elevators={elevators}
          canConfirm={false}
          actions={{ ...actions, setBilling: vi.fn() }}
        />
      </ToastProvider>,
    );
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.getByText("Fee unchanged")).toBeTruthy();
  });
});

describe("PartsQueueScreen", () => {
  beforeEach(cleanup);

  it("tells a viewer who may approve parts", () => {
    renderWithIntl(
      <ToastProvider>
        <PartsQueueScreen
          items={[]}
          elevators={elevators}
          canApprove={false}
          actions={{ approve: vi.fn(), reject: vi.fn() }}
        />
      </ToastProvider>,
    );
    expect(screen.getByText(/Approving them is for the Head of Servicing/)).toBeTruthy();
  });

  const part = (over: Partial<QueuedPart> = {}): QueuedPart => ({
    id: "0193f1c2-0000-7000-8000-0000000000b1",
    elevatorId: ELEVATOR,
    installedOn: "2026-12-02",
    partName: "Buton cabină",
    partCode: null,
    quantity: "2",
    unit: "buc",
    unitPriceBani: null,
    billable: true,
    requestedAt: "2026-12-02T08:00:00Z",
    ...over,
  });

  it("approves a part without a price and sends it to the chosen buyer (CRM revision 1, remark 2)", async () => {
    const approve = vi.fn().mockResolvedValue({ ok: true, data: { billInMonth: null } });
    renderWithIntl(
      <ToastProvider>
        <PartsQueueScreen
          items={[part()]}
          elevators={elevators}
          canApprove
          canOrder
          buyers={[
            { id: "0193f1c2-0000-7000-8000-0000000000c2", name: "Vasile Buyer" },
            { id: "0193f1c2-0000-7000-8000-0000000000c1", name: "Ana Buyer" },
          ]}
          actions={{ approve, reject: vi.fn() }}
        />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Approve" }));
    const drawer = await screen.findByRole("dialog");
    expect(within(drawer).getByText(/the accountant sets it/)).toBeTruthy();
    await userEvent.click(within(drawer).getByLabelText(/Responsible/));
    const options = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(options.filter((o) => o?.includes("Buyer"))).toEqual(["Ana Buyer", "Vasile Buyer"]);
    await userEvent.click(screen.getByRole("option", { name: "Ana Buyer" }));
    await userEvent.type(
      within(drawer).getByLabelText(/Link to the item/),
      "https://shop.example/b",
    );
    await userEvent.click(within(drawer).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(approve).toHaveBeenCalled());
    expect(approve.mock.calls[0]![0]).toMatchObject({
      sparePartId: "0193f1c2-0000-7000-8000-0000000000b1",
      orderThroughProcurement: true,
      assigneeId: "0193f1c2-0000-7000-8000-0000000000c1",
      referenceUrl: "https://shop.example/b",
    });
  });

  it("lists parts awaiting a price, with Set price only for the accountant", () => {
    const { rerender } = renderWithIntl(
      <ToastProvider>
        <PartsQueueScreen
          items={[]}
          unpriced={[part()]}
          elevators={elevators}
          canApprove={false}
          actions={{ approve: vi.fn(), reject: vi.fn(), price: vi.fn() }}
        />
      </ToastProvider>,
    );
    const section = screen.getByRole("region", { name: /Awaiting Price/ });
    expect(section.id).toBe("awaiting-price");
    expect(within(section).getByText("Price needed")).toBeTruthy();
    expect(within(section).queryByRole("button", { name: "Set price" })).toBeNull();
    rerender(
      <ToastProvider>
        <PartsQueueScreen
          items={[]}
          unpriced={[part()]}
          elevators={elevators}
          canApprove={false}
          canPrice
          actions={{ approve: vi.fn(), reject: vi.fn(), price: vi.fn() }}
        />
      </ToastProvider>,
    );
    expect(screen.getByRole("button", { name: "Set price" })).toBeTruthy();
  });
});
