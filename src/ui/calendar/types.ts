import type { ReactNode } from "react";

/** Calendar views (ADR-099): month, week and day grids, and the Agenda list. */
export type CalendarView = "month" | "week" | "day" | "agenda";

export const CALENDAR_VIEWS: readonly CalendarView[] = ["month", "week", "day", "agenda"];

/**
 * How an entry looks. Colours come from tokens only: a meeting is primary,
 * an urgent task danger, a high one warning, a done one success, other
 * tasks neutral, and a colleague's busy time a hatched muted block.
 */
export type CalendarTone = "primary" | "neutral" | "success" | "warning" | "danger" | "busy";

export interface CalendarEntry {
  /** Unique on screen: each occurrence of a repeating meeting has its own id. */
  readonly id: string;
  readonly title: string;
  /** An instant (ISO with offset), or a "YYYY-MM-DD" day for an all-day entry. */
  readonly start: string;
  /** Exclusive end (an instant, or the day after the last day); none for a one-day item. */
  readonly end?: string | undefined;
  readonly allDay: boolean;
  readonly tone: CalendarTone;
  /** A second line, such as the place. */
  readonly detail?: string | undefined;
  /** Struck through (a done task). */
  readonly done?: boolean | undefined;
  /** The reader may drag it to another time or day. */
  readonly movable?: boolean | undefined;
  /** The reader may drag its end (a timed meeting). */
  readonly resizable?: boolean | undefined;
}

/** Where an entry was dropped: its new start and exclusive end. */
export interface CalendarMove {
  readonly id: string;
  readonly allDay: boolean;
  /** "YYYY-MM-DD" when all day, else an ISO instant. */
  readonly start: string;
  readonly end: string | null;
}

/** A click on an empty day or time slot. */
export interface CalendarSlot {
  readonly day: string;
  /** "HH:MM" in Chisinau, or null on a month or all-day cell. */
  readonly time: string | null;
}

/** The shown range, as ISO instants (start inclusive, end exclusive). */
export interface CalendarRange {
  readonly from: string;
  readonly to: string;
}

export interface CalendarProps {
  readonly entries: readonly CalendarEntry[];
  readonly view: CalendarView;
  readonly onViewChange: (view: CalendarView) => void;
  /** Any day inside the shown view, "YYYY-MM-DD". */
  readonly date: string;
  readonly onDateChange: (day: string) => void;
  /** Called with the shown range after every change of view or date. */
  readonly onRangeChange?: ((range: CalendarRange) => void) | undefined;
  readonly onEntryClick?: ((id: string) => void) | undefined;
  /** Resolves false to put the entry back (refused or failed). */
  readonly onEntryMove?: ((move: CalendarMove) => Promise<boolean>) | undefined;
  readonly onSlotClick?: ((slot: CalendarSlot) => void) | undefined;
  /** Names the calendar for screen readers. */
  readonly label: string;
  readonly loading?: boolean | undefined;
  /** Text for a view with nothing in it (Agenda). */
  readonly emptyText: string;
  /** Extra controls at the end of the toolbar (filters). */
  readonly toolbarEnd?: ReactNode;
}
