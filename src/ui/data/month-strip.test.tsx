import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MonthStrip, monthStripDays } from "./month-strip";
import { StatusTile } from "./status-tile";

describe("monthStripDays", () => {
  it("marks stopped days by kind and billing, and days after the last one as future", () => {
    const days = monthStripDays(6, 5, [
      { fromDay: 2, toDay: 2, kind: "broken", excluded: true },
      { fromDay: 3, toDay: 4, kind: "other", excluded: false },
    ]);
    expect(days).toEqual([
      "service",
      "broken-excluded",
      "other-billed",
      "other-billed",
      "service",
      "future",
    ]);
  });

  it("clips periods to the month and lets the last one win on overlap", () => {
    expect(
      monthStripDays(3, null, [
        { fromDay: -4, toDay: 1, kind: "other", excluded: true },
        { fromDay: 3, toDay: 40, kind: "broken", excluded: false },
      ]),
    ).toEqual(["other-excluded", "service", "broken-billed"]);
  });
});

describe("MonthStrip", () => {
  it("is one image with a text summary, one cell per day", () => {
    const { container } = render(
      <MonthStrip
        daysInMonth={31}
        lastDay={14}
        periods={[{ fromDay: 13, toDay: 14, kind: "broken", excluded: true }]}
        label="December 2026: 2 days stopped, 2 excluded from billing"
      />,
    );
    const strip = screen.getByRole("img", { name: /2 days stopped/ });
    expect(strip).toBeInTheDocument();
    expect(container.querySelectorAll("[data-day]")).toHaveLength(31);
    expect(container.querySelector('[data-day="13"]')).toHaveAttribute(
      "data-state",
      "broken-excluded",
    );
  });
});

describe("StatusTile", () => {
  it("names the elevator and its state, shows an icon, and opens on click", async () => {
    const onClick = vi.fn();
    render(
      <StatusTile
        state="out_other"
        title="L-000122"
        subtitle="Sc. 2"
        aside="6 d"
        label="L-000122, Out of Service, no power or other, 6 days"
        onClick={onClick}
      />,
    );
    const tile = screen.getByRole("button", { name: /L-000122, Out of Service/ });
    expect(tile).toHaveAttribute("data-state", "out_other");
    expect(tile.querySelector("svg")).not.toBeNull();
    await userEvent.click(tile);
    expect(onClick).toHaveBeenCalledOnce();
  });
});
