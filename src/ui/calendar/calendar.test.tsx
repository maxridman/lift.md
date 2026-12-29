import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "../../../tests/utils/render";
import { CalendarImpl } from "./adapter";
import type { CalendarEntry, CalendarProps } from "./types";

const ENTRIES: readonly CalendarEntry[] = [
  {
    id: "m:1",
    title: "Weekly planning",
    start: "2026-12-29T09:00:00+02:00",
    end: "2026-12-29T10:00:00+02:00",
    allDay: false,
    tone: "primary",
    detail: "Office, room 2",
  },
  { id: "t:2", title: "Send the acts", start: "2026-12-30", allDay: true, tone: "warning" },
  { id: "t:3", title: "Old task", start: "2026-12-28", allDay: true, tone: "neutral", done: true },
];

function setup(over: Partial<CalendarProps> = {}) {
  const props: CalendarProps = {
    label: "Tasks and meetings calendar",
    emptyText: "Nothing planned",
    entries: ENTRIES,
    view: "week",
    onViewChange: vi.fn(),
    date: "2026-12-29",
    onDateChange: vi.fn(),
    ...over,
  };
  renderWithIntl(<CalendarImpl {...props} />);
  return props;
}

describe("Calendar", () => {
  it("is a named region with its own toolbar and shows the entries in Chisinau time", async () => {
    setup();
    const region = screen.getByRole("region", { name: "Tasks and meetings calendar" });
    expect(region).toBeInTheDocument();
    expect(await screen.findByText("Weekly planning")).toBeInTheDocument();
    expect(screen.getByText("Office, room 2")).toBeInTheDocument();
    expect(screen.getByText("Send the acts")).toBeInTheDocument();
    expect(screen.getByText("09:00–10:00")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Week", pressed: true })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Month", pressed: false })).toBeInTheDocument();
  });

  it("marks done tasks", async () => {
    setup();
    const done = await screen.findByText("Old task");
    expect(done.closest(".lift-calendar-done")).not.toBeNull();
  });

  it("asks the page to change the view instead of changing it itself", async () => {
    const props = setup();
    await userEvent.click(screen.getByRole("button", { name: "Agenda" }));
    expect(props.onViewChange).toHaveBeenCalledWith("agenda");
  });

  it("reports the new day when the arrows leave the shown week", async () => {
    const props = setup();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(props.onDateChange).toHaveBeenCalledWith("2027-01-04"));
  });

  it("passes the clicked entry's id", async () => {
    const onEntryClick = vi.fn();
    setup({ onEntryClick });
    await userEvent.click(await screen.findByText("Weekly planning"));
    expect(onEntryClick).toHaveBeenCalledWith("m:1");
  });

  it("shows the empty text in Agenda when nothing is planned", async () => {
    setup({ view: "agenda", entries: [] });
    expect(await screen.findByText("Nothing planned")).toBeInTheDocument();
  });
});
