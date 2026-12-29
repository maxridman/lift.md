import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { IsoDate } from "@/platform/dates";
import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { MeetingDrawer, newMeetingDefaults, type MeetingView } from "./meeting-drawer";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/tasks",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const ME = "0193f1c2-0000-7000-8000-0000000000b1";
const BOSS = "0193f1c2-0000-7000-8000-0000000000b2";
const ID = "0193f1c2-0000-7000-8000-0000000000c1";

const meeting = (over: Partial<MeetingView> = {}): MeetingView => ({
  id: ID,
  version: 1,
  title: "Weekly planning",
  description: null,
  location: "Office, room 2",
  guests: null,
  startsAt: "2026-12-29T07:00:00.000Z",
  endsAt: "2026-12-29T08:00:00.000Z",
  allDay: false,
  repeat: { kind: "none", until: null, count: null },
  organizerId: BOSS,
  elevatorId: null,
  projectId: null,
  clientId: null,
  participants: [
    { userId: BOSS, name: "Ana Rusu", answer: "going", reminderMinutes: [15] },
    { userId: ME, name: "Ion Ciobanu", answer: "pending", reminderMinutes: [15] },
  ],
  canEdit: false,
  about: null,
  ...over,
});

const ok = () =>
  vi.fn<(v: unknown) => Promise<{ ok: true; data: undefined }>>(async () => ({
    ok: true,
    data: undefined,
  }));

function setup(view: MeetingView, occurrenceOn: IsoDate | null = null, self = ME) {
  const actions = {
    get: vi.fn(async () => ({ ok: true as const, data: view })),
    create: ok(),
    update: ok(),
    cancel: ok(),
    answer: ok(),
    setReminders: ok(),
    findBusy: vi.fn(async () => ({ ok: true as const, data: [] })),
  };
  renderWithIntl(
    <ToastProvider>
      <MeetingDrawer
        meetingId={view.id}
        occurrenceOn={occurrenceOn}
        self={self}
        staff={[
          { value: BOSS, label: "Ana Rusu" },
          { value: ME, label: "Ion Ciobanu" },
        ]}
        actions={actions}
        onClose={vi.fn()}
      />
    </ToastProvider>,
  );
  return actions;
}

describe("newMeetingDefaults", () => {
  it("starts at 09:00 for an all-day slot and lasts an hour", () => {
    const v = newMeetingDefaults({ day: "2026-12-29" as IsoDate, time: null });
    expect(v).toMatchObject({ startTime: "09:00", endTime: "10:00", reminders: ["15"] });
  });

  it("never ends after 23:45 on the same day", () => {
    const v = newMeetingDefaults({ day: "2026-12-29" as IsoDate, time: "23:30" });
    expect(v).toMatchObject({ startDay: "2026-12-29", endDay: "2026-12-29", endTime: "23:45" });
  });
});

describe("MeetingDrawer", () => {
  it("shows the meeting in Chisinau time and lets a participant answer", async () => {
    const user = userEvent.setup();
    const actions = setup(meeting());
    expect(await screen.findByRole("dialog", { name: "Weekly planning" })).toBeInTheDocument();
    expect(await screen.findByText("Office, room 2")).toBeInTheDocument();
    expect(screen.getByText(/09:00/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Edit/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Maybe" }));
    expect(actions.answer).toHaveBeenCalledWith({ id: ID, answer: "maybe" });
  });

  it("offers the organiser this-and-later edits and a single cancel on a later occurrence", async () => {
    setup(
      meeting({ canEdit: true, repeat: { kind: "weekly", until: null, count: null } }),
      "2027-01-05" as IsoDate,
      BOSS,
    );
    expect(await screen.findByRole("button", { name: "Edit this and later" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit the whole series" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel this one" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel the series" })).toBeInTheDocument();
  });

  it("asks before cancelling the whole meeting", async () => {
    const user = userEvent.setup();
    const actions = setup(meeting({ canEdit: true }), null, BOSS);
    await user.click(await screen.findByRole("button", { name: "Cancel meeting" }));
    expect(actions.cancel).not.toHaveBeenCalled();
    const confirm = await screen.findByRole("dialog", { name: "Cancel the meeting?" });
    await user.click(within(confirm).getByRole("button", { name: "Cancel meeting" }));
    expect(actions.cancel).toHaveBeenCalledWith({ id: ID, version: 1 });
  });
});
