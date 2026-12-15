import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { RosterGrid } from "./roster-grid";

describe("RosterGrid", () => {
  const days = [
    { iso: "2026-12-14", label: "Mon 14" },
    { iso: "2026-12-15", label: "Tue 15", today: true },
  ];

  it("is a table with a caption, a row per person and a column per day", () => {
    render(
      <RosterGrid
        caption="Maintenance roster"
        personHeading="Technician"
        days={days}
        rows={[
          { id: "a", label: "Ion Popescu" },
          { id: "b", label: "Vasile Rusu" },
        ]}
        cell={(row, day) => (row === "a" && day === "2026-12-15" ? <span>L-000123</span> : null)}
      />,
    );
    const table = screen.getByRole("table", { name: "Maintenance roster" });
    expect(within(table).getAllByRole("columnheader")).toHaveLength(3);
    const ion = within(table).getByRole("row", { name: /Ion Popescu/ });
    expect(within(ion).getByText("L-000123")).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Tue 15" }).getAttribute("aria-current")).toBe(
      "date",
    );
  });

  it("renders an empty team as headings only", () => {
    render(
      <RosterGrid
        caption="Empty"
        personHeading="Installer"
        days={days}
        rows={[]}
        cell={() => null}
      />,
    );
    expect(screen.getAllByRole("row")).toHaveLength(1);
  });
});
