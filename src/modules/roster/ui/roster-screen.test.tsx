import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { RosterWeek } from "../service/roster";
import { RosterScreen } from "./roster-screen";

/* CRM revision 2 PR C (ADR-081): a roster's week. */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/servicing/roster",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

afterEach(cleanup);

const ok = () => vi.fn(async () => ({ ok: true as const, data: undefined }));
const ION = "0194f1c2-0000-7000-8000-000000000001";
const LIFT = "0194f1c2-0000-7000-8000-000000000002";
const days = [
  "2026-12-14",
  "2026-12-15",
  "2026-12-16",
  "2026-12-17",
  "2026-12-18",
  "2026-12-19",
  "2026-12-20",
];

const week = (over: Partial<RosterWeek> = {}): RosterWeek => ({
  team: "maintenance",
  days,
  today: "2026-12-15",
  people: [{ id: ION, name: "Ion Popescu" }],
  entries: [
    {
      id: "e1",
      team: "maintenance",
      personId: ION,
      startOn: "2026-12-15",
      endOn: "2026-12-15",
      status: "visited",
      version: 2,
      note: null,
      visitedAt: new Date("2026-12-15T08:30:00Z"),
      target: { kind: "elevator", id: LIFT, label: "L-000123", detail: "str. Ismail 5" },
    },
    {
      id: "e2",
      team: "maintenance",
      personId: ION,
      startOn: "2026-12-16",
      endOn: "2026-12-16",
      status: "planned",
      version: 1,
      note: null,
      visitedAt: null,
      target: { kind: "elevator", id: LIFT, label: "L-000124", detail: "str. Ismail 7" },
    },
  ],
  canManage: true,
  ownOnly: false,
  ...over,
});

const render = (w: RosterWeek, cancel = ok()) =>
  renderWithIntl(
    <ToastProvider>
      <RosterScreen
        week={w}
        prevHref="/servicing/roster?week=2026-12-07"
        nextHref="/servicing/roster?week=2026-12-21"
        targets={[{ value: LIFT, label: "L-000123 · str. Ismail 5" }]}
        actions={{ assign: ok(), cancel }}
      />
    </ToastProvider>,
  );

describe("RosterScreen", () => {
  it("shows each person's week with visited and planned entries", () => {
    render(week());
    const row = screen.getByRole("row", { name: /Ion Popescu/ });
    expect(within(row).getByRole("link", { name: "L-000123" })).toBeTruthy();
    expect(within(row).getByText("Visited")).toBeTruthy();
    expect(within(row).getByText("Planned")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Plan Visit" })).toBeTruthy();
  });

  it("cancels a planned visit with a reason", async () => {
    const user = userEvent.setup();
    const cancel = ok();
    render(week(), cancel);
    await user.click(screen.getByRole("button", { name: "Cancel L-000124" }));
    await user.type(await screen.findByRole("textbox", { name: /Reason/ }), "Client away");
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Cancel Entry" }));
    expect(cancel).toHaveBeenCalledWith({ id: "e2", version: 1, reason: "Client away" });
  });

  it("gives a team member a read-only view of their own row", () => {
    render(week({ canManage: false, ownOnly: true }));
    expect(screen.queryByRole("button", { name: "Plan Visit" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Cancel L-/ })).toBeNull();
    expect(screen.getByText("You see your own row only.")).toBeTruthy();
  });

  it("explains an empty team", () => {
    render(week({ people: [], entries: [] }));
    expect(screen.getByText("No maintenance technicians")).toBeTruthy();
  });
});
