"use client";
/*
 * The only file that imports FullCalendar 7 (ADR-099; MIT, pinned 7.2.0 with
 * temporal-polyfill 1.0.9). Screens use `Calendar` from `@/ui`, so the
 * library can be swapped. Loaded on the client only, in its own chunk.
 * The classic theme draws the grid; calendar.css maps its colours to our
 * tokens, and the toolbar is ours, built from `@/ui` buttons.
 */
import "@fullcalendar/react/skeleton.css";
import "@fullcalendar/react/themes/classic/theme.css";
import "./calendar.css";

import FullCalendar, {
  type DateClickInfo,
  type DatesSetInfo,
  type EventChangeInfo,
  type EventClickInfo,
  type EventInput,
  useCalendarController,
} from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/react/daygrid";
import interactionPlugin from "@fullcalendar/react/interaction";
import listPlugin from "@fullcalendar/react/list";
import ruLocale from "@fullcalendar/react/locales/ru";
import roLocale from "@fullcalendar/react/locales/ro";
import classicTheme from "@fullcalendar/react/themes/classic";
import timeGridPlugin from "@fullcalendar/react/timegrid";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef } from "react";

import { todayInChisinau } from "@/platform/dates";

import { cn } from "../lib/cn";
import { Button, IconButton } from "../primitives/button";
import {
  CALENDAR_VIEWS,
  type CalendarEntry,
  type CalendarProps,
  type CalendarTone,
  type CalendarView,
} from "./types";

const ZONE = "Europe/Chisinau";
const FC_VIEW: Record<CalendarView, string> = {
  month: "dayGridMonth",
  week: "timeGridWeek",
  day: "timeGridDay",
  agenda: "listWeek",
};
const PLUGINS = [dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin, classicTheme];
const LOCALES = { ro: roLocale, ru: ruLocale } as const;

/** Token colours per tone (fill and text); busy blocks get a hatch from calendar.css. */
const TONE: Record<CalendarTone, { color: string; contrast: string }> = {
  primary: { color: "var(--primary-solid)", contrast: "var(--on-primary)" },
  neutral: { color: "var(--surface-muted)", contrast: "var(--text)" },
  success: { color: "var(--success-subtle)", contrast: "var(--success)" },
  warning: { color: "var(--warning-subtle)", contrast: "var(--warning)" },
  danger: { color: "var(--danger-subtle)", contrast: "var(--danger)" },
  busy: { color: "var(--surface-hover)", contrast: "var(--text-muted)" },
};

function toEvent(e: CalendarEntry): EventInput {
  const tone = TONE[e.tone];
  return {
    id: e.id,
    title: e.title,
    start: e.start,
    ...(e.end ? { end: e.end } : {}),
    allDay: e.allDay,
    startEditable: e.movable === true,
    durationEditable: e.resizable === true,
    color: tone.color,
    contrastColor: tone.contrast,
    className: cn(
      `lift-calendar-${e.tone}`,
      e.done && "lift-calendar-done",
      e.movable && "lift-calendar-movable",
    ),
    extendedProps: { detail: e.detail ?? null },
  };
}

/** "2027-01-05T09:30:00+02:00" → "09:30" (the calendar's own zone, Chisinau). */
const timeOf = (iso: string): string | null => /T(\d{2}:\d{2})/.exec(iso)?.[1] ?? null;
const dayOf = (iso: string): string => iso.slice(0, 10);
/** The Chisinau day of an instant (a view's midnight is 22:00 or 21:00 UTC the day before). */
const chisinauDay = (d: Date): string => todayInChisinau(d);

export function CalendarImpl({
  entries,
  view,
  onViewChange,
  date,
  onDateChange,
  onRangeChange,
  onEntryClick,
  onEntryMove,
  onSlotClick,
  label,
  loading,
  emptyText,
  toolbarEnd,
}: CalendarProps) {
  const t = useTranslations("ui.calendar");
  const locale = useLocale();
  const controller = useCalendarController();
  const events = useMemo(() => entries.map(toEvent), [entries]);
  // The props drive the view; the library's own state follows them.
  const shown = useRef({ view, date });
  useEffect(() => {
    if (shown.current.view !== view) controller.changeView(FC_VIEW[view]);
    if (shown.current.date !== date) controller.gotoDate(date);
    shown.current = { view, date };
  }, [controller, view, date]);

  const datesSet = (info: DatesSetInfo) => {
    onRangeChange?.({ from: info.startStr, to: info.endStr });
    const current = controller.view;
    if (!current) return;
    const first = chisinauDay(current.currentStart);
    const end = chisinauDay(current.currentEnd);
    // Prev, next, Today or a day link left the shown day behind: report the new one.
    if (shown.current.date < first || shown.current.date >= end) {
      shown.current = { ...shown.current, date: first };
      onDateChange(first);
    }
  };
  const moved = async (info: EventChangeInfo) => {
    const ok = onEntryMove
      ? await onEntryMove({
          id: info.event.id,
          allDay: info.event.allDay,
          start: info.event.allDay ? dayOf(info.event.startStr) : info.event.startStr,
          end: info.event.endStr
            ? info.event.allDay
              ? dayOf(info.event.endStr)
              : info.event.endStr
            : null,
        }).catch(() => false)
      : false;
    if (!ok) info.revert();
  };
  const step = (go: "prev" | "next" | "today") => {
    controller[go]();
  };

  return (
    <section aria-label={label} aria-busy={loading || undefined} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => step("today")}>
          {t("today")}
        </Button>
        <IconButton label={t("previous")} variant="ghost" size="sm" onClick={() => step("prev")}>
          <ChevronLeft />
        </IconButton>
        <IconButton label={t("next")} variant="ghost" size="sm" onClick={() => step("next")}>
          <ChevronRight />
        </IconButton>
        <h2
          className="min-w-0 flex-1 truncate font-display text-section-title text-text"
          aria-live="polite"
        >
          {controller.view?.title ?? " "}
        </h2>
        <div role="group" aria-label={t("views")} className="flex flex-wrap gap-1">
          {CALENDAR_VIEWS.map((v) => (
            <Button
              key={v}
              size="sm"
              variant={v === view ? "primary" : "secondary"}
              aria-pressed={v === view}
              onClick={() => onViewChange(v)}
            >
              {t(`view.${v}`)}
            </Button>
          ))}
        </div>
        {toolbarEnd}
      </div>
      <div className={cn("lift-calendar-frame", loading && "opacity-60")}>
        <FullCalendar
          controller={controller}
          plugins={PLUGINS}
          scopeClass="lift-calendar"
          headerToolbar={false}
          initialView={FC_VIEW[view]}
          initialDate={date}
          timeZone={ZONE}
          locale={locale === "ro" || locale === "ru" ? LOCALES[locale] : "en-GB"}
          firstDay={1}
          height="auto"
          nowIndicator
          dayMaxEvents
          scrollTime="08:00:00"
          slotDuration="00:30:00"
          snapDuration="00:15:00"
          eventTimeFormat={{ hour: "2-digit", minute: "2-digit", hour12: false }}
          slotHeaderFormat={{ hour: "2-digit", minute: "2-digit", hour12: false }}
          events={events}
          editable={Boolean(onEntryMove)}
          eventClick={(info: EventClickInfo) => {
            info.jsEvent.preventDefault();
            onEntryClick?.(info.event.id);
          }}
          eventDrop={moved}
          eventResize={moved}
          dateClick={(info: DateClickInfo) =>
            onSlotClick?.({
              day: dayOf(info.dateStr),
              time: info.allDay ? null : timeOf(info.dateStr),
            })
          }
          datesSet={datesSet}
          noEventsContent={emptyText}
          eventContent={(arg) => (
            <span className="lift-calendar-event">
              {arg.timeText ? <span className="lift-calendar-time">{arg.timeText}</span> : null}
              <span className="lift-calendar-title">{arg.event.title}</span>
              {arg.event.extendedProps.detail ? (
                <span className="lift-calendar-detail">
                  {String(arg.event.extendedProps.detail)}
                </span>
              ) : null}
            </span>
          )}
        />
      </div>
    </section>
  );
}
