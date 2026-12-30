import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ClosingCard } from "@/modules/billing/ui/closing-card";
import type { RosterEntry } from "@/modules/roster";
import { TodayRosterCard } from "@/modules/roster/ui/today-roster-card";
import { StoppedNowCard } from "@/modules/servicing/ui/stopped-now-card";
import type { CalendarItem, CalendarMeeting } from "@/modules/tasks";

import { renderWithIntl } from "../../../../../tests/utils/render";
import { todayItems } from "./task-blocks";
import { rosterToday } from "./work-blocks";

vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const TODAY = "2026-12-29";
const NOW = new Date("2026-12-29T09:00:00Z"); // 11:00 in Chisinau

describe("todayItems", () => {
  const meeting = (over: Partial<CalendarMeeting>): CalendarMeeting => ({
    kind: "meeting",
    id: "m1",
    version: 1,
    occurrenceOn: TODAY,
    title: "Meeting",
    location: null,
    start: new Date("2026-12-29T08:00:00Z"),
    end: new Date("2026-12-29T08:30:00Z"),
    allDay: false,
    repeatKind: "none",
    organizerId: "boss",
    myAnswer: "pending",
    userIds: ["me"],
    canMove: false,
    ...over,
  });
  const run = (items: CalendarItem[]) => todayItems(items, "me", TODAY, NOW);

  it("puts all-day items first, then by the time in Chisinau", () => {
    const items = run([
      meeting({
        id: "late",
        start: new Date("2026-12-29T14:00:00Z"),
        end: new Date("2026-12-29T15:00:00Z"),
      }),
      meeting({ id: "early" }),
      meeting({
        id: "all",
        allDay: true,
        start: new Date("2026-12-28T22:00:00Z"),
        end: new Date("2026-12-29T22:00:00Z"),
      }),
    ]);
    expect(items.map((i) => [i.key, i.time, i.past])).toEqual([
      [`all:${TODAY}`, null, false],
      [`early:${TODAY}`, "10:00", true],
      [`late:${TODAY}`, "16:00", false],
    ]);
  });

  it("leaves out declined meetings, other people's and tasks without a time", () => {
    const task = {
      kind: "task" as const,
      id: "t",
      version: 1,
      title: "Task",
      dueOn: TODAY,
      dueMinute: null,
      start: null,
      end: null,
      status: "open" as const,
      priority: "standard" as const,
      assigneeId: "me",
      createdBy: "me",
      canMove: true,
    };
    expect(
      run([
        meeting({ myAnswer: "not_going" }),
        meeting({ userIds: ["other"] }),
        { kind: "busy", userId: "other", start: NOW, end: NOW, allDay: false },
        task,
      ]),
    ).toEqual([]);
    expect(run([{ ...task, dueMinute: 1020 }])).toMatchObject([{ kind: "task", time: "17:00" }]);
  });

  it("asks for an answer only from who was invited", () => {
    expect(run([meeting({})])[0]!.unanswered).toBe(true);
    expect(run([meeting({ organizerId: "me" })])[0]!.unanswered).toBe(false);
    expect(run([meeting({ myAnswer: "going" })])[0]!.unanswered).toBe(false);
  });
});

describe("rosterToday", () => {
  const entry = (over: Partial<RosterEntry>): RosterEntry => ({
    id: "e",
    team: "maintenance",
    personId: "p1",
    startOn: TODAY,
    endOn: TODAY,
    status: "planned",
    version: 1,
    note: null,
    visitedAt: null,
    target: { kind: "elevator", id: "l", label: "L10001", detail: "str. Test 1" },
    ...over,
  });
  const people = [
    { id: "p1", name: "Ion" },
    { id: "p2", name: "Ana" },
  ];

  it("counts today's visits per person and names the next lift", () => {
    const entries = [
      entry({ status: "visited" }),
      entry({ target: { kind: "elevator", id: "x", label: "L10002", detail: "str. Test 2" } }),
      entry({ status: "cancelled" }),
      entry({ startOn: "2026-12-30", endOn: "2026-12-30" }),
    ];
    const rows = rosterToday({ team: "maintenance", today: TODAY, people, entries });
    expect(rows).toEqual([
      { id: "p1", name: "Ion", total: 2, visited: 1, detail: "L10002 · str. Test 2" },
    ]);
    renderWithIntl(<TodayRosterCard team="maintenance" people={rows} />);
    expect(screen.getByText("Next: L10002 · str. Test 2")).toBeInTheDocument();
    expect(screen.getByText("1 of 2 visited")).toBeInTheDocument();
  });

  it("names the projects of an installer whose days cover today", () => {
    const entries = [
      entry({
        team: "installation",
        startOn: "2026-12-28",
        endOn: "2026-12-31",
        target: { kind: "project", id: "x", label: "PRJ-1", detail: "House" },
      }),
    ];
    const rows = rosterToday({ team: "installation", today: TODAY, people, entries });
    renderWithIntl(<TodayRosterCard team="installation" people={rows} />);
    expect(screen.getByText("PRJ-1 · House")).toBeInTheDocument();
    expect(screen.queryByText(/visited/)).toBeNull();
  });
});

describe("the closing and stopped blocks", () => {
  const closing = { month: "2026-12", statements: 4, approved: 3, sent: 1 };

  it("shows progress and what is left, linking only what the reader may open", () => {
    renderWithIntl(
      <ClosingCard
        closing={{
          ...closing,
          left: [
            { step: "stopsToConfirm", n: 2, href: null },
            { step: "bankToReview", n: 7, href: "/bank/transactions?tab=review" },
          ],
        }}
      />,
    );
    expect(screen.getByRole("heading", { name: "Closing December 2026" })).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Statements approved" })).toHaveAttribute(
      "aria-valuenow",
      "75",
    );
    expect(screen.queryByRole("link", { name: /Stops waiting/ })).toBeNull();
    expect(screen.getByRole("link", { name: /Bank payments/ })).toBeInTheDocument();
  });

  it("says when the month can be closed, and only then", () => {
    // A correction still in draft: both bars are full, yet the month can't close.
    const full = { ...closing, approved: 4, sent: 4 };
    const drafts = { step: "drafts" as const, n: 1, href: null };
    const { rerender } = renderWithIntl(<ClosingCard closing={{ ...full, left: [drafts] }} />);
    expect(screen.queryByText(/can be closed\.$/)).toBeNull();
    rerender(<ClosingCard closing={{ ...full, left: [] }} />);
    expect(screen.getByText("Nothing is left: the month can be closed.")).toBeInTheDocument();
    rerender(<ClosingCard closing={null} />);
    expect(screen.getByText(/No generated month/)).toBeInTheDocument();
  });

  it("lists stopped elevators, without the address for who can't open the register", () => {
    renderWithIntl(
      <StoppedNowCard
        total={9}
        stops={[
          {
            id: "a",
            elevator: { id: "l", code: "L10001", address: "str. Test 1" },
            reason: "breakdown",
            days: 9,
          },
          { id: "b", elevator: null, reason: "breakdown", days: 1 },
        ]}
      />,
    );
    expect(screen.getByText("Longest first, 2 of 9")).toBeInTheDocument();
    expect(screen.getByText("9 days")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "L10001" })).toHaveLength(1);
  });
});
