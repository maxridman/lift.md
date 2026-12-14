import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { QueuedIdle } from "../service/queues";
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

describe("IdleQueueScreen billing switch (CRM revision 1, remark 6)", () => {
  beforeEach(cleanup);

  it("shows the switch on every stop tile for the Head of Servicing and sends the change", async () => {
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
    const switches = screen.getAllByRole("switch", { name: /Exclude the stop of L-001/ });
    expect(switches).toHaveLength(2);
    expect(switches[0]!.getAttribute("aria-checked")).toBe("true");
    expect(switches[1]!.getAttribute("aria-checked")).toBe("false");
    // The switch shows the state, so the "Fee unchanged" badge is not repeated.
    expect(screen.queryByText("Fee unchanged")).toBeNull();
    await userEvent.click(switches[0]!);
    await waitFor(() =>
      expect(setBilling).toHaveBeenCalledWith({
        idlePeriodId: "0193f1c2-0000-7000-8000-0000000000a1",
        excluded: false,
      }),
    );
  });

  it("shows no switch to a viewer", () => {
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
    expect(screen.queryByRole("switch")).toBeNull();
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
});
