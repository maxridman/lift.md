"use client";

import { CalendarX, Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import { addDays, chisinauInstant, chisinauWall, formatDate, type IsoDate } from "@/platform/dates";
import {
  Alert,
  Badge,
  type BadgeTone,
  Button,
  ConfirmDialog,
  DescriptionList,
  Drawer,
  type FieldSpec,
  type LookupOption,
  SchemaFormDrawer,
  Skeleton,
  useActionRunner,
} from "@/ui";

import {
  DEFAULT_REMINDERS,
  formatMinute,
  MAX_PARTICIPANTS,
  MAX_REMINDERS,
  type MeetingAnswer,
  REMINDER_CHOICES,
  REPEAT_KINDS,
  type RepeatRule,
} from "../engine/calendar";
import {
  createMeetingSchema,
  setMeetingRemindersSchema,
  type TaskTargetHit,
  updateMeetingSchema,
} from "../schemas";

/*
 * Meetings on the Tasks calendar (ADR-099): the form to plan or change one,
 * and its drawer with who comes, my answer, my reminders, and cancelling one
 * occurrence or the whole meeting.
 */

type Action = (values: unknown) => Promise<ActionResult<unknown>>;
type T = (key: string, values?: Record<string, string | number>) => string;
type Values = Record<string, unknown>;

export interface MeetingView {
  id: string;
  version: number;
  title: string;
  description: string | null;
  location: string | null;
  guests: string | null;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  repeat: RepeatRule;
  organizerId: string;
  elevatorId: string | null;
  projectId: string | null;
  clientId: string | null;
  participants: {
    userId: string;
    name: string;
    answer: MeetingAnswer;
    reminderMinutes: number[];
  }[];
  canEdit: boolean;
  about: {
    kind: "elevator" | "project" | "client";
    id: string;
    label: string;
    href: string;
  } | null;
}

export interface MeetingActions {
  get: (values: unknown) => Promise<ActionResult<MeetingView>>;
  create: Action;
  update: Action;
  cancel: Action;
  answer: Action;
  setReminders: Action;
  searchTargets?: (values: unknown) => Promise<ActionResult<TaskTargetHit[]>>;
  findBusy: (
    values: unknown,
  ) => Promise<ActionResult<{ userId: string; start: string; end: string }[]>>;
}

export interface StaffOption {
  value: string;
  label: string;
}

const STEP = 15;
const TIMES = Array.from({ length: (24 * 60) / STEP }, (_, i) => formatMinute(i * STEP));
const ANSWER_TONE: Record<MeetingAnswer, BadgeTone> = {
  pending: "neutral",
  going: "success",
  not_going: "danger",
  maybe: "warning",
};

export function reminderLabel(t: T, minutes: number): string {
  if (minutes === 0) return t("calendar.remindAtStart");
  if (minutes % 1440 === 0) return t("calendar.remindDays", { count: minutes / 1440 });
  if (minutes % 60 === 0) return t("calendar.remindHours", { count: minutes / 60 });
  return t("calendar.remindMinutes", { count: minutes });
}

const reminderOptions = (t: T) =>
  REMINDER_CHOICES.map((m) => ({ value: String(m), label: reminderLabel(t, m) }));

function aboutOption(
  t: T,
  hit: Pick<TaskTargetHit, "kind" | "id" | "label" | "hint">,
): LookupOption {
  return {
    key: `${hit.kind}:${hit.id}`,
    label: hit.label,
    hint: hit.hint ?? t(`calendar.aboutKind.${hit.kind}`),
    values: {
      elevatorId: hit.kind === "elevator" ? hit.id : null,
      projectId: hit.kind === "project" ? hit.id : null,
      clientId: hit.kind === "client" ? hit.id : null,
    },
  };
}

function aboutField(t: T, search: NonNullable<MeetingActions["searchTargets"]>): FieldSpec {
  return {
    name: "about",
    label: t("calendar.about"),
    kind: "lookup",
    hint: t("calendar.aboutHint"),
    lookup: {
      placeholder: t("calendar.aboutPlaceholder"),
      clear: { elevatorId: null, projectId: null, clientId: null },
      load: async (q: string) => {
        const result = await search({ q });
        if (!result.ok) throw new Error(result.problem.code);
        return result.data.map((hit) => aboutOption(t, hit));
      },
    },
  };
}

/** The fields of the meeting form; the organiser is left out of the people list. */
function meetingFields(
  t: T,
  staff: readonly StaffOption[],
  organizer: string | null,
  search: MeetingActions["searchTargets"],
  withReminders: boolean,
): FieldSpec[] {
  const times = TIMES.map((v) => ({ value: v, label: v }));
  const timed = (v: Values) => !v.allDay;
  const repeats = (v: Values) => (v.repeat as { kind?: string } | undefined)?.kind !== "none";
  return [
    { name: "title", label: t("calendar.meetingTitle"), required: true },
    { name: "allDay", label: t("calendar.allDay"), kind: "checkbox" },
    { name: "startDay", label: t("calendar.startDay"), kind: "date", required: true },
    {
      name: "startTime",
      label: t("calendar.startTime"),
      kind: "search",
      options: times,
      when: timed,
    },
    { name: "endDay", label: t("calendar.endDay"), kind: "date", required: true },
    { name: "endTime", label: t("calendar.endTime"), kind: "search", options: times, when: timed },
    {
      name: "participantIds",
      label: t("calendar.participants"),
      kind: "multi",
      hint: t("calendar.participantsHint"),
      options: staff.filter((s) => s.value !== organizer),
      max: MAX_PARTICIPANTS,
    },
    { name: "location", label: t("calendar.location") },
    ...(search ? [aboutField(t, search)] : []),
    {
      name: "repeat.kind",
      label: t("calendar.repeat"),
      kind: "select",
      options: REPEAT_KINDS.map((k) => ({ value: k, label: t(`calendar.repeats.${k}`) })),
    },
    {
      name: "repeat.until",
      label: t("calendar.repeatUntil"),
      kind: "date",
      hint: t("calendar.repeatUntilHint"),
      when: repeats,
    },
    ...(withReminders
      ? [
          {
            name: "reminders",
            label: t("calendar.reminders"),
            kind: "multi" as const,
            hint: t("calendar.remindersHint"),
            options: reminderOptions(t),
            max: MAX_REMINDERS,
          },
        ]
      : []),
    { name: "guests", label: t("calendar.guests"), hint: t("calendar.guestsHint") },
    { name: "description", label: t("descriptionField"), kind: "textarea" },
  ];
}

/** The start and end the form describes, for the busy warning (offset close enough). */
function spanOf(v: Values): { startsAt: string; endsAt: string } | null {
  const day = (x: unknown) => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null);
  const time = (x: unknown) => (typeof x === "string" && /^\d{2}:\d{2}$/.test(x) ? x : null);
  const startDay = day(v.startDay);
  const endDay = day(v.endDay);
  if (!startDay || !endDay) return null;
  // Chisinau wall time to an instant, summer (+03:00) and winter (+02:00) alike.
  const at = (d: string, hhmm: string) =>
    chisinauInstant({
      day: d as IsoDate,
      minute: +hhmm.slice(0, 2) * 60 + +hhmm.slice(3),
    }).toISOString();
  if (v.allDay) return { startsAt: at(startDay, "00:00"), endsAt: at(addDays(endDay, 1), "00:00") };
  const s = time(v.startTime);
  const e = time(v.endTime);
  if (!s || !e) return null;
  return { startsAt: at(startDay, s), endsAt: at(endDay, e) };
}

/** "Ion is busy then": the people already in another meeting at that time (who only). */
function BusyHint({
  values,
  staff,
  meetingId,
  findBusy,
}: {
  values: Values;
  staff: readonly StaffOption[];
  meetingId: string | null;
  findBusy: MeetingActions["findBusy"];
}) {
  const t = useTranslations("tasks") as T;
  const [found, setFound] = useState<{ key: string; ids: string[] }>({ key: "", ids: [] });
  const people = (values.participantIds as string[] | undefined) ?? [];
  const span = spanOf(values);
  const key = span && people.length > 0 ? `${people.join()}|${span.startsAt}|${span.endsAt}` : "";
  useEffect(() => {
    if (!key) return;
    const [ids = "", startsAt, endsAt] = key.split("|");
    let live = true;
    const timer = setTimeout(() => {
      void findBusy({
        participantIds: ids.split(","),
        startsAt,
        endsAt,
        ...(meetingId ? { meetingId } : {}),
      }).then((r) => {
        if (live) setFound({ key, ids: r.ok ? [...new Set(r.data.map((b) => b.userId))] : [] });
      });
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, findBusy, meetingId]);
  // A warning for other people or another time is stale: show only the current one.
  const busy = key && found.key === key ? found.ids : [];
  if (busy.length === 0) return null;
  const names = busy.map((id) => staff.find((s) => s.value === id)?.label ?? "—").join(", ");
  return <Alert tone="warning" title={t("calendar.busyWarning", { names })} />;
}

/** Where a new meeting starts when planned from an empty slot (an hour long). */
export function newMeetingDefaults(slot: { day: IsoDate; time: string | null }): Values {
  const start = slot.time ?? "09:00";
  const [h = 9, m = 0] = start.split(":").map(Number);
  const endMinute = Math.min(h * 60 + m + 60, 23 * 60 + 45);
  return {
    title: "",
    allDay: false,
    startDay: slot.day,
    startTime: start,
    endDay: slot.day,
    endTime: formatMinute(endMinute),
    location: "",
    guests: "",
    description: "",
    participantIds: [],
    about: null,
    elevatorId: null,
    projectId: null,
    clientId: null,
    repeat: { kind: "none", until: null, count: null },
    reminders: DEFAULT_REMINDERS.map(String),
  };
}

function dayDiff(a: IsoDate, b: IsoDate): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** The form's values for an edit; from a later occurrence of a series, it starts on that day. */
function editDefaults(t: T, m: MeetingView, fromDay: IsoDate | null): Values {
  const start = chisinauWall(new Date(m.startsAt));
  const end = chisinauWall(new Date(m.endsAt));
  const shift = fromDay ? dayDiff(start.day, fromDay) : 0;
  const lastDay = m.allDay ? addDays(end.day, -1) : end.day;
  return {
    id: m.id,
    version: m.version,
    fromDay,
    title: m.title,
    allDay: m.allDay,
    startDay: addDays(start.day, shift),
    startTime: m.allDay ? null : formatMinute(start.minute),
    endDay: addDays(lastDay, shift),
    endTime: m.allDay ? null : formatMinute(end.minute),
    location: m.location ?? "",
    guests: m.guests ?? "",
    description: m.description ?? "",
    participantIds: m.participants.filter((p) => p.userId !== m.organizerId).map((p) => p.userId),
    about: m.about ? aboutOption(t, { ...m.about, hint: null }) : null,
    elevatorId: m.elevatorId,
    projectId: m.projectId,
    clientId: m.clientId,
    repeat: { kind: m.repeat.kind, until: m.repeat.until, count: m.repeat.count },
  };
}

export function MeetingForm({
  meeting,
  fromDay,
  defaults,
  staff,
  self,
  actions,
  onClose,
}: {
  /** Absent for a new meeting. */
  meeting?: MeetingView;
  fromDay?: IsoDate | null;
  defaults?: Values;
  staff: readonly StaffOption[];
  self: string | null;
  actions: MeetingActions;
  onClose: () => void;
}) {
  const t = useTranslations("tasks") as T;
  const editing = meeting !== undefined;
  return (
    <SchemaFormDrawer
      open
      onOpenChange={onClose}
      formId={editing ? "meeting-edit" : "meeting-create"}
      title={editing ? t("calendar.editMeeting") : t("calendar.newMeeting")}
      intro={editing && fromDay ? t("calendar.editFromIntro") : t("calendar.newMeetingIntro")}
      schema={editing ? updateMeetingSchema : createMeetingSchema}
      defaults={editing ? editDefaults(t, meeting, fromDay ?? null) : (defaults ?? {})}
      fields={meetingFields(
        t,
        staff,
        meeting?.organizerId ?? self,
        actions.searchTargets,
        !editing,
      )}
      action={editing ? actions.update : actions.create}
      idempotent={!editing}
      success={editing ? t("calendar.meetingSaved") : t("calendar.meetingCreated")}
      summary={(values) => (
        <BusyHint
          values={values}
          staff={staff}
          meetingId={meeting?.id ?? null}
          findBusy={actions.findBusy}
        />
      )}
      onDone={onClose}
    />
  );
}

function whenText(t: T, m: MeetingView, occurrenceOn: IsoDate | null): string {
  const start = chisinauWall(new Date(m.startsAt));
  const end = chisinauWall(new Date(m.endsAt));
  const shift = occurrenceOn ? dayDiff(start.day, occurrenceOn) : 0;
  const day = (d: IsoDate) => formatDate(addDays(d, shift));
  if (m.allDay) {
    const last = addDays(end.day, -1);
    return last === start.day
      ? t("calendar.allDayOn", { day: day(start.day) })
      : `${day(start.day)} – ${day(last)}`;
  }
  const from = `${day(start.day)} ${formatMinute(start.minute)}`;
  const to =
    end.day === start.day
      ? formatMinute(end.minute)
      : `${day(end.day)} ${formatMinute(end.minute)}`;
  return `${from} – ${to}`;
}

function repeatText(t: T, r: RepeatRule): string {
  const kind = t(`calendar.repeats.${r.kind}`);
  if (r.until) return t("calendar.repeatUntilText", { kind, day: formatDate(r.until) });
  if (r.count) return t("calendar.repeatCountText", { kind, count: r.count });
  return kind;
}

function useMeeting(get: MeetingActions["get"], id: string, round: number) {
  const [meeting, setMeeting] = useState<MeetingView | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void get({ id }).then((r) => {
      if (!live) return;
      if (r.ok) setMeeting(r.data);
      else setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [get, id, round]);
  return { meeting, failed };
}

export function MeetingDrawer({
  meetingId,
  occurrenceOn,
  self,
  staff,
  actions,
  onClose,
}: {
  meetingId: string;
  /** The occurrence clicked (a series), or null when opened from a link. */
  occurrenceOn: IsoDate | null;
  self: string | null;
  staff: readonly StaffOption[];
  actions: MeetingActions;
  onClose: () => void;
}) {
  const t = useTranslations("tasks") as T;
  const run = useActionRunner();
  const [round, setRound] = useState(0);
  const { meeting, failed } = useMeeting(actions.get, meetingId, round);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<"series" | "from" | null>(null);
  const [cancelling, setCancelling] = useState<"one" | "all" | null>(null);
  const [reminding, setReminding] = useState(false);
  const refresh = () => setRound((n) => n + 1);

  const act = async (call: () => Promise<ActionResult<unknown>>, done: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await run(call, done);
      refresh();
    } catch {
      // The problem is already shown.
    } finally {
      setBusy(false);
    }
  };

  const mine = meeting?.participants.find((p) => p.userId === self) ?? null;
  const repeating = meeting !== null && meeting.repeat.kind !== "none";
  const firstDay = meeting ? chisinauWall(new Date(meeting.startsAt)).day : null;
  const later = repeating && occurrenceOn !== null && occurrenceOn !== firstDay;

  const body = !meeting ? null : (
    <div className="flex flex-col gap-6">
      {mine ? (
        <section aria-labelledby="meeting-answer" className="flex flex-col gap-2">
          <h3 id="meeting-answer" className="text-label font-semibold text-text">
            {t("calendar.myAnswer")}
          </h3>
          <div className="flex flex-wrap gap-2">
            {(["going", "maybe", "not_going"] as const).map((a) => (
              <Button
                key={a}
                size="sm"
                variant={mine.answer === a ? "primary" : "secondary"}
                aria-pressed={mine.answer === a}
                disabled={busy}
                onClick={() =>
                  act(() => actions.answer({ id: meeting.id, answer: a }), t("calendar.answered"))
                }
              >
                {t(`calendar.answers.${a}`)}
              </Button>
            ))}
          </div>
        </section>
      ) : null}
      {meeting.canEdit ? (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            iconLeft={<Pencil />}
            onClick={() => setEditing(later ? "from" : "series")}
          >
            {later ? t("calendar.editFrom") : t("calendar.edit")}
          </Button>
          {later ? (
            <Button size="sm" variant="ghost" onClick={() => setEditing("series")}>
              {t("calendar.editSeries")}
            </Button>
          ) : null}
          {repeating && occurrenceOn ? (
            <Button
              size="sm"
              variant="ghost"
              iconLeft={<CalendarX />}
              onClick={() => setCancelling("one")}
            >
              {t("calendar.cancelOne")}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            iconLeft={<CalendarX />}
            onClick={() => setCancelling("all")}
          >
            {repeating ? t("calendar.cancelSeries") : t("calendar.cancelMeeting")}
          </Button>
        </div>
      ) : null}
      <DescriptionList
        columns={2}
        items={[
          { label: t("calendar.when"), value: whenText(t, meeting, occurrenceOn), wide: true },
          ...(repeating
            ? [{ label: t("calendar.repeat"), value: repeatText(t, meeting.repeat), wide: true }]
            : []),
          { label: t("calendar.location"), value: meeting.location ?? "—" },
          {
            label: t("calendar.organizer"),
            value:
              meeting.participants.find((p) => p.userId === meeting.organizerId)?.name ??
              staff.find((s) => s.value === meeting.organizerId)?.label ??
              "—",
          },
          {
            label: t("calendar.about"),
            value: meeting.about ? (
              <Link href={meeting.about.href} className="text-primary hover:underline">
                {meeting.about.label}
              </Link>
            ) : (
              "—"
            ),
          },
          ...(meeting.guests ? [{ label: t("calendar.guests"), value: meeting.guests }] : []),
          ...(meeting.description
            ? [{ label: t("descriptionField"), value: meeting.description, wide: true }]
            : []),
        ]}
      />
      <section aria-labelledby="meeting-people" className="flex flex-col gap-2">
        <h3 id="meeting-people" className="text-label font-semibold text-text">
          {t("calendar.participants")}
        </h3>
        <ul className="flex flex-col gap-1.5">
          {meeting.participants.map((p) => (
            <li key={p.userId} className="flex items-center justify-between gap-2 text-body">
              <span>
                {p.name}
                {p.userId === meeting.organizerId ? (
                  <span className="text-text-muted"> · {t("calendar.organizer")}</span>
                ) : null}
              </span>
              <Badge tone={ANSWER_TONE[p.answer]}>{t(`calendar.answers.${p.answer}`)}</Badge>
            </li>
          ))}
        </ul>
      </section>
      {mine ? (
        <section aria-labelledby="meeting-reminders" className="flex flex-col gap-2">
          <h3 id="meeting-reminders" className="text-label font-semibold text-text">
            {t("calendar.myReminders")}
          </h3>
          <p className="text-body text-text-muted">
            {mine.reminderMinutes.length > 0
              ? mine.reminderMinutes.map((m) => reminderLabel(t, m)).join(", ")
              : t("calendar.noReminders")}
          </p>
          <Button
            size="sm"
            variant="secondary"
            className="self-start"
            onClick={() => setReminding(true)}
          >
            {t("calendar.changeReminders")}
          </Button>
        </section>
      ) : null}
    </div>
  );

  return (
    <>
      <Drawer
        open
        onOpenChange={(o) => !o && onClose()}
        title={meeting?.title ?? t("calendar.meeting")}
      >
        {failed ? (
          <Alert tone="danger" title={t("calendar.meetingGone")} />
        ) : meeting ? (
          body
        ) : (
          <div className="flex flex-col gap-3" aria-busy="true">
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-24 w-full" />
          </div>
        )}
      </Drawer>
      {meeting && editing ? (
        <MeetingForm
          meeting={meeting}
          fromDay={editing === "from" ? occurrenceOn : null}
          staff={staff}
          self={self}
          actions={actions}
          onClose={() => {
            setEditing(null);
            refresh();
          }}
        />
      ) : null}
      {meeting && reminding && mine ? (
        <SchemaFormDrawer
          open
          onOpenChange={() => setReminding(false)}
          formId="meeting-reminders"
          title={t("calendar.myReminders")}
          intro={t("calendar.remindersHint")}
          schema={setMeetingRemindersSchema}
          defaults={{ id: meeting.id, minutes: mine.reminderMinutes.map(String) }}
          fields={[
            {
              name: "minutes",
              label: t("calendar.reminders"),
              kind: "multi",
              options: reminderOptions(t),
              max: MAX_REMINDERS,
            },
          ]}
          action={actions.setReminders}
          success={t("calendar.remindersSaved")}
          onDone={() => {
            setReminding(false);
            refresh();
          }}
        />
      ) : null}
      {meeting ? (
        <ConfirmDialog
          open={cancelling !== null}
          onOpenChange={(o) => !o && setCancelling(null)}
          title={cancelling === "one" ? t("calendar.cancelOneTitle") : t("calendar.cancelTitle")}
          description={t("calendar.cancelHint")}
          confirmLabel={
            cancelling === "one" ? t("calendar.cancelOne") : t("calendar.cancelMeeting")
          }
          tone="danger"
          onConfirm={async () => {
            const one = cancelling === "one";
            await run(
              () =>
                actions.cancel({
                  id: meeting.id,
                  version: meeting.version,
                  ...(one ? { occurrenceOn } : {}),
                }),
              t("calendar.cancelled"),
            );
            setCancelling(null);
            if (one) refresh();
            else onClose();
          }}
        />
      ) : null}
    </>
  );
}
