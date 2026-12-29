"use client";

import { CalendarPlus, List } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Link, usePathname, useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import { addDays, chisinauInstant, type IsoDate, todayInChisinau } from "@/platform/dates";
import {
  Alert,
  Button,
  buttonVariants,
  Calendar,
  type CalendarEntry,
  type CalendarMove,
  type CalendarRange,
  type CalendarSlot,
  type CalendarView,
  Icon,
  MultiSelect,
  PageHeader,
  Select,
  useActionRunner,
} from "@/ui";

import type { MeetingAnswer, RepeatKind } from "../engine/calendar";
import type { TaskPriority } from "../engine/tasks";
import {
  type MeetingActions,
  MeetingDrawer,
  MeetingForm,
  newMeetingDefaults,
  type StaffOption,
} from "./meeting-drawer";

/*
 * The Tasks calendar (ADR-099): my tasks with a due day (and time) and my
 * meetings by month, week, day or as an Agenda list; colleagues I pick show
 * as busy time only (Max, 2026-12-29). The giver drags a task to another
 * day; the organiser drags a single meeting. View, day and side live in the
 * URL (?view=calendar&cv=week&d=2027-01-05).
 */

type Action = (values: unknown) => Promise<ActionResult<unknown>>;
type T = (key: string, values?: Record<string, string>) => string;

/** What the calendar action returns (instants as ISO strings). */
export type CalendarItemView =
  | {
      kind: "task";
      id: string;
      version: number;
      title: string;
      dueOn: string;
      dueMinute: number | null;
      start: string | null;
      end: string | null;
      status: "open" | "done";
      priority: TaskPriority;
      canMove: boolean;
    }
  | {
      kind: "meeting";
      id: string;
      version: number;
      occurrenceOn: string;
      title: string;
      location: string | null;
      start: string;
      end: string;
      allDay: boolean;
      repeatKind: RepeatKind;
      myAnswer: MeetingAnswer | null;
      canMove: boolean;
    }
  | { kind: "busy"; userId: string; start: string; end: string; allDay: boolean };

export interface CalendarScreenActions extends MeetingActions {
  list: (values: unknown) => Promise<ActionResult<CalendarItemView[]>>;
  reschedule: Action;
  move: Action;
}

export type CalendarSide = "mine" | "given";
const SIDES: readonly CalendarSide[] = ["mine", "given"];

const PRIORITY_TONE = { urgent: "danger", important: "warning", standard: "neutral" } as const;
const PHONE = "(max-width: 767px)";
const MAX_PEOPLE = 10;
const HOUR_MS = 3_600_000;

function keyOf(item: CalendarItemView): string {
  if (item.kind === "task") return `t:${item.id}`;
  if (item.kind === "meeting") return `m:${item.id}:${item.occurrenceOn}`;
  return `b:${item.userId}:${item.start}`;
}

/** An all-day item's days: FullCalendar takes days, the server gives Chisinau midnights. */
const dayOf = (iso: string) => todayInChisinau(new Date(iso));

function toEntry(item: CalendarItemView, t: T, names: Map<string, string>): CalendarEntry {
  const id = keyOf(item);
  if (item.kind === "task") {
    const done = item.status === "done";
    return {
      id,
      title: item.title,
      start: item.start ?? item.dueOn,
      end: item.end ?? undefined,
      allDay: item.start === null,
      tone: done ? "success" : PRIORITY_TONE[item.priority],
      detail: done ? t("calendar.taskDone") : t("calendar.task"),
      done,
      movable: item.canMove && !done,
    };
  }
  if (item.kind === "busy") {
    return {
      id,
      title: t("calendar.busyOf", { name: names.get(item.userId) ?? "—" }),
      start: item.allDay ? dayOf(item.start) : item.start,
      end: item.allDay ? dayOf(item.end) : item.end,
      allDay: item.allDay,
      tone: "busy",
    };
  }
  const declined = item.myAnswer === "not_going";
  return {
    id,
    title: item.title,
    start: item.allDay ? dayOf(item.start) : item.start,
    end: item.allDay ? dayOf(item.end) : item.end,
    allDay: item.allDay,
    tone: declined ? "neutral" : "primary",
    detail: declined ? t("calendar.answers.not_going") : (item.location ?? undefined),
    movable: item.canMove,
    resizable: item.canMove && !item.allDay,
  };
}

/** A day to the instant of its Chisinau midnight. */
const midnight = (day: IsoDate) => chisinauInstant({ day, minute: 0 }).toISOString();

/** The move a drop asks the server for. */
function moveInput(item: CalendarItemView, move: CalendarMove): Record<string, unknown> | null {
  if (item.kind === "task") {
    return {
      id: item.id,
      version: item.version,
      dueOn: move.start.slice(0, 10),
      dueTime: move.allDay ? null : move.start.slice(11, 16),
    };
  }
  if (item.kind !== "meeting") return null;
  const endsAt = move.allDay
    ? midnight(move.end ?? addDays(move.start, 1))
    : (move.end ?? new Date(Date.parse(move.start) + HOUR_MS).toISOString());
  return {
    id: item.id,
    version: item.version,
    allDay: move.allDay,
    startsAt: move.allDay ? midnight(move.start) : move.start,
    endsAt,
  };
}

interface ViewState {
  view: CalendarView;
  date: IsoDate;
  side: CalendarSide;
}

/** The view lives in the URL; replaceState keeps it there without a server round trip. */
function useUrlState(initial: ViewState) {
  const [state, setState] = useState(initial);
  const update = useCallback((next: Partial<ViewState>) => {
    setState((s) => {
      const merged = { ...s, ...next };
      const params = new URLSearchParams(window.location.search);
      params.set("view", "calendar");
      params.set("cv", merged.view);
      params.set("d", merged.date);
      if (merged.side === "mine") params.delete("side");
      else params.set("side", merged.side);
      params.delete("meeting");
      window.history.replaceState(null, "", `${window.location.pathname}?${params}`);
      return merged;
    });
  }, []);
  return [state, update] as const;
}

/** The items of the shown range, loaded again after each change. */
function useCalendarItems(
  list: CalendarScreenActions["list"],
  range: CalendarRange | null,
  side: CalendarSide,
  people: string[],
) {
  const [round, setRound] = useState(0);
  const key = range ? JSON.stringify([range.from, range.to, side, people, round]) : null;
  // The last answer, with the request it answers: loading until it matches the current one.
  const [result, setResult] = useState<{
    key: string | null;
    items: CalendarItemView[];
    failed: boolean;
  }>({ key: null, items: [], failed: false });
  useEffect(() => {
    if (!key || !range) return;
    let live = true;
    void list({ from: range.from, to: range.to, side, people })
      .then(
        (r) => r,
        () => null,
      )
      .then((r) => {
        if (!live) return;
        setResult((prev) => ({
          key,
          items: r?.ok ? r.data : prev.items,
          failed: !r?.ok,
        }));
      });
    return () => {
      live = false;
    };
    // `key` carries range, side, people and round.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, key]);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  return {
    items: result.items,
    loading: key !== null && result.key !== key,
    failed: result.failed,
    reload,
  };
}

export function CalendarScreen({
  initialView,
  initialDate,
  side: initialSide,
  staff,
  self,
  openMeetingId,
  actions,
}: {
  /** From the link (?cv=); null lets a phone open on the Agenda. */
  initialView: CalendarView | null;
  initialDate: IsoDate;
  side: CalendarSide;
  staff: StaffOption[];
  self: string | null;
  openMeetingId: string | null;
  actions: CalendarScreenActions;
}) {
  const t = useTranslations("tasks") as unknown as T;
  const tn = useTranslations("nav");
  const router = useRouter();
  const pathname = usePathname();
  const run = useActionRunner();
  const [state, update] = useUrlState({
    view: initialView ?? "week",
    date: initialDate,
    side: initialSide,
  });
  const [people, setPeople] = useState<string[]>([]);
  const [range, setRange] = useState<CalendarRange | null>(null);
  const { items, loading, failed, reload } = useCalendarItems(
    actions.list,
    range,
    state.side,
    people,
  );
  const [opened, setOpened] = useState<{ id: string; day: IsoDate | null } | null>(
    openMeetingId ? { id: openMeetingId, day: null } : null,
  );
  const [planning, setPlanning] = useState<CalendarSlot | null>(null);
  const names = useMemo(() => new Map(staff.map((s) => [s.value, s.label])), [staff]);
  const entries = useMemo(() => items.map((i) => toEntry(i, t, names)), [items, t, names]);
  const byKey = useMemo(() => new Map(items.map((i) => [keyOf(i), i])), [items]);

  useEffect(() => {
    if (!initialView && window.matchMedia(PHONE).matches) update({ view: "agenda" });
  }, [initialView, update]);

  const onMove = async (move: CalendarMove): Promise<boolean> => {
    const item = byKey.get(move.id);
    const input = item ? moveInput(item, move) : null;
    if (!item || !input) return false;
    const call = item.kind === "task" ? actions.reschedule : actions.move;
    try {
      await run(
        () => call(input),
        item.kind === "task" ? t("calendar.taskMoved") : t("calendar.meetingMoved"),
      );
      return true;
    } catch {
      return false;
    } finally {
      reload();
    }
  };

  const onClick = (key: string) => {
    const item = byKey.get(key);
    if (item?.kind === "task") router.push(`${pathname}?task=${item.id}`);
    if (item?.kind === "meeting") {
      setOpened({ id: item.id, day: item.repeatKind === "none" ? null : item.occurrenceOn });
    }
  };

  const toolbarEnd = (
    <div className="flex flex-wrap items-center gap-2 max-md:w-full">
      <Select<CalendarSide>
        size="sm"
        aria-label={t("calendar.whose")}
        value={state.side}
        onChange={(v) => v && update({ side: v })}
        options={SIDES.map((s) => ({ value: s, label: t(`calendar.sides.${s}`) }))}
      />
      <div className="w-64 max-md:w-full">
        <MultiSelect
          aria-label={t("calendar.colleagues")}
          placeholder={t("calendar.colleagues")}
          value={people}
          onChange={setPeople}
          max={MAX_PEOPLE}
          options={staff.filter((s) => s.value !== self)}
        />
      </div>
    </div>
  );

  return (
    <>
      <PageHeader
        title={t("pageTitle")}
        description={t("calendar.description")}
        breadcrumbs={[{ label: tn("groupOverview") }, { label: t("pageTitle") }]}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href={state.side === "mine" ? pathname : `${pathname}?side=given`}
              className={buttonVariants({ variant: "secondary" })}
            >
              <Icon icon={List} />
              {t("calendar.listView")}
            </Link>
            <Button
              iconLeft={<CalendarPlus />}
              onClick={() => setPlanning({ day: state.date, time: null })}
              data-guide="tasks.newMeeting"
            >
              {t("calendar.newMeeting")}
            </Button>
          </div>
        }
      />
      {failed ? (
        <Alert
          tone="danger"
          title={t("calendar.loadFailed")}
          action={
            <Button size="sm" variant="secondary" onClick={reload}>
              {t("calendar.retry")}
            </Button>
          }
        />
      ) : null}
      <Calendar
        label={t("calendar.label")}
        entries={entries}
        view={state.view}
        onViewChange={(view) => update({ view })}
        date={state.date}
        onDateChange={(date) => update({ date })}
        onRangeChange={setRange}
        onEntryClick={onClick}
        onEntryMove={onMove}
        onSlotClick={setPlanning}
        loading={loading}
        emptyText={t("calendar.empty")}
        toolbarEnd={toolbarEnd}
      />
      {opened ? (
        <MeetingDrawer
          key={`${opened.id}:${opened.day ?? ""}`}
          meetingId={opened.id}
          occurrenceOn={opened.day}
          self={self}
          staff={staff}
          actions={actions}
          onClose={() => {
            setOpened(null);
            reload();
          }}
        />
      ) : null}
      {planning ? (
        <MeetingForm
          defaults={newMeetingDefaults(planning)}
          staff={staff}
          self={self}
          actions={actions}
          onClose={() => {
            setPlanning(null);
            reload();
          }}
        />
      ) : null}
    </>
  );
}
