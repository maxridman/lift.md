"use client";
/*
 * Public Calendar (ADR-099): month, week, day and Agenda views of entries,
 * with drag to re-plan and a click on an empty slot. FullCalendar is loaded
 * on the client only (next/dynamic, ssr:false), and only where a calendar is
 * shown. The Agenda view is the accessible list of the same entries.
 */
import dynamic from "next/dynamic";

import type { CalendarProps } from "./types";

function Placeholder() {
  return (
    <div
      aria-hidden="true"
      className="h-160 w-full animate-pulse rounded-md border border-border bg-surface-muted"
    />
  );
}

const CalendarImpl = dynamic(() => import("./adapter").then((m) => m.CalendarImpl), {
  ssr: false,
  loading: () => <Placeholder />,
});

export function Calendar(props: CalendarProps) {
  return <CalendarImpl {...props} />;
}
