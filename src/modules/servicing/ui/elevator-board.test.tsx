import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { type BoardElevator, boardMonth, boardRows, type BoardStop } from "../board";
import { ElevatorBoardScreen, type ElevatorBoardQuery } from "./elevator-board";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/servicing/board",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const id = (n: number) => `0193f1c2-0000-7000-8000-00000000000${n}`;
const elevator = (n: number, over: Partial<BoardElevator> = {}): BoardElevator => ({
  id: id(n),
  code: `E-00${n}`,
  entrance: null,
  buildingId: "b1",
  address: "str. Test 1",
  locality: "Chișinău",
  clientId: "c1",
  clientName: "Alfa SRL",
  ...over,
});
const stop = (n: number, over: Partial<BoardStop> = {}): BoardStop => ({
  id: `0193f1c2-0000-7000-8000-0000000000a${n}`,
  elevatorId: id(n),
  from: "2026-12-05",
  until: null,
  reason: "breakdown",
  affectsFee: true,
  status: "confirmed",
  ...over,
});

const month = boardMonth("2026-12", "2026-12-14");
const rows = boardRows(
  [
    elevator(1),
    elevator(2),
    elevator(3, { clientId: "c2", clientName: "Beta SRL", buildingId: "b2", address: "bd. Doi 2" }),
  ],
  [stop(2), stop(3, { reason: "power_outage", affectsFee: false, status: "reported" })],
  month,
);
const query: ElevatorBoardQuery = { view: "list", state: null, q: "", group: "client", city: null };
const actions = {
  record: vi.fn(),
  end: vi.fn(),
  confirm: vi.fn(),
  reject: vi.fn(),
  setBilling: vi.fn(),
};

function renderBoard(over: { canWrite?: boolean; initial?: Partial<ElevatorBoardQuery> } = {}) {
  return renderWithIntl(
    <ToastProvider>
      <ElevatorBoardScreen
        rows={rows}
        view={{ month: "2026-12", label: "December 2026", daysInMonth: 31, lastDay: 14 }}
        months={[{ value: "2026-12", label: "December 2026" }]}
        initial={{ ...query, ...over.initial }}
        today="2026-12-14"
        canWrite={over.canWrite ?? true}
        canConfirm={over.canWrite ?? true}
        truncatedAt={null}
        actions={actions}
      />
    </ToastProvider>,
  );
}

describe("ElevatorBoardScreen", () => {
  beforeEach(cleanup);

  it("groups elevators by client with their three states, list by default", () => {
    renderBoard();
    expect(screen.getByRole("heading", { name: "Elevator Board" })).toBeTruthy();
    expect(screen.getByText("Alfa SRL")).toBeTruthy();
    expect(screen.getByText("Beta SRL")).toBeTruthy();
    expect(screen.getByText("E-001")).toBeTruthy();
    expect(screen.getAllByText("In Service").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Out of Service · Broken").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Out of Service · No Power / Other").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "List" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("filters to broken elevators only", async () => {
    renderBoard();
    await userEvent.click(screen.getByRole("button", { name: /^Broken/ }));
    expect(screen.getByText("E-002")).toBeTruthy();
    expect(screen.queryByText("E-001")).toBeNull();
    expect(screen.queryByText("E-003")).toBeNull();
  });

  it("shows tiles on the board view and opens the elevator's drawer", async () => {
    renderBoard({ initial: { view: "board" } });
    await userEvent.click(screen.getByRole("button", { name: /E-002/ }));
    const drawer = screen.getByRole("dialog");
    expect(within(drawer).getByRole("button", { name: "Back in Service" })).toBeTruthy();
  });

  it("offers no buttons to a view-only reader", async () => {
    renderBoard({ canWrite: false, initial: { view: "board" } });
    expect(screen.getByText(/only servicing staff record stops/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /E-002/ }));
    const drawer = screen.getByRole("dialog");
    expect(within(drawer).queryByRole("button", { name: "Back in Service" })).toBeNull();
    expect(within(drawer).queryByRole("button", { name: /Add Period/ })).toBeNull();
  });
});
