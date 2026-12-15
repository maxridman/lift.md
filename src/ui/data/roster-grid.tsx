import type { ReactNode } from "react";

import { cn } from "../lib/cn";

export interface RosterGridDay {
  /** "YYYY-MM-DD" */
  iso: string;
  /** Column heading, e.g. "Tue 15". */
  label: string;
  today?: boolean;
}

export interface RosterGridRow {
  id: string;
  label: string;
}

export interface RosterGridProps {
  /** Accessible name of the table, e.g. "Maintenance roster, 14 to 20 December". */
  caption: string;
  /** Heading of the people column. */
  personHeading: string;
  days: readonly RosterGridDay[];
  rows: readonly RosterGridRow[];
  /** What a person's day holds; null or empty renders an empty cell. */
  cell: (rowId: string, day: string) => ReactNode;
  className?: string;
}

/**
 * A week as a grid (rosters, ADR-081): one row per person, one column per
 * day, today's column tinted. The table scrolls sideways on narrow screens
 * with the people column kept in view.
 */
export function RosterGrid({
  caption,
  personHeading,
  days,
  rows,
  cell,
  className,
}: RosterGridProps) {
  return (
    <div data-slot="roster-grid" className={cn("overflow-x-auto", className)}>
      <table className="w-full min-w-224 table-fixed border-collapse text-table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th
              scope="col"
              className="sticky start-0 z-10 w-44 border-b border-border bg-surface px-3 py-2 text-start text-table-head text-text-muted"
            >
              {personHeading}
            </th>
            {days.map((d) => (
              <th
                key={d.iso}
                scope="col"
                aria-current={d.today ? "date" : undefined}
                className={cn(
                  "border-b border-border px-2 py-2 text-start text-table-head text-text-muted",
                  d.today && "bg-primary-subtle text-text",
                )}
              >
                {d.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="align-top">
              <th
                scope="row"
                className="sticky start-0 z-10 border-b border-border bg-surface px-3 py-2 text-start font-medium"
              >
                {r.label}
              </th>
              {days.map((d) => (
                <td
                  key={d.iso}
                  className={cn(
                    "border-b border-border px-1.5 py-1.5",
                    d.today && "bg-primary-subtle/50",
                  )}
                >
                  <div className="flex flex-col gap-1">{cell(r.id, d.iso)}</div>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
