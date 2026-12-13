import { cleanup, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { QueuedIdle } from "../service/queues";
import { IdleQueueScreen } from "./queue-screens";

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

  it("lists the elevators stopped now on the Stopped Now tab, without confirm buttons", () => {
    renderWithIntl(
      <ToastProvider>
        <IdleQueueScreen
          tab="open"
          items={[]}
          ongoing={[idle()]}
          elevators={elevators}
          canConfirm
          actions={actions}
        />
      </ToastProvider>,
    );
    expect(screen.getByRole("tab", { name: /Stopped Now/, selected: true })).toBeTruthy();
    expect(screen.getByText("L-001")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
  });

  it("keeps the queue to confirm as the first tab", () => {
    renderWithIntl(
      <ToastProvider>
        <IdleQueueScreen items={[idle()]} elevators={elevators} canConfirm actions={actions} />
      </ToastProvider>,
    );
    expect(screen.getByRole("tab", { name: /To Confirm/, selected: true })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Confirm" })).toBeTruthy();
  });
});
