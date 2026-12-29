"use client";

import { BellOff, BellRing, Check, Pencil, RotateCcw, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Badge,
  Button,
  DateText,
  DescriptionList,
  Drawer,
  type FieldSpec,
  type LookupOption,
  SchemaFormDrawer,
  StatusBadge,
  Textarea,
  useActionRunner,
} from "@/ui";

import { formatMinute, MAX_REMINDERS, REMINDER_CHOICES } from "../engine/calendar";
import { MAX_NOTE, MAX_REMIND_HOURS, TASK_PRIORITIES } from "../engine/tasks";
import { setTaskReminderSchema, type TaskTargetHit, updateTaskSchema } from "../schemas";
import type { TaskView } from "./tasks-screen";

/*
 * One general task (ADR-076, ADR-083): its state and buttons, notes (a
 * running log, loaded when the drawer opens) and reminders.
 */

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

export interface TaskNoteView {
  id: string;
  body: string;
  author: string;
  createdAt: string;
}

export type TaskTargetSearch = (values: unknown) => Promise<ActionResult<TaskTargetHit[]>>;

export interface TaskDrawerActions {
  /** Absent for a reader who can see neither elevators nor projects. */
  searchTargets?: TaskTargetSearch;
  update: Action;
  setStatus: Action;
  addNote: Action;
  loadNotes: (values: unknown) => Promise<ActionResult<TaskNoteView[]>>;
  setReminder: Action;
  stopReminder: Action;
}

export const PRIORITY_TONE = {
  urgent: "danger",
  important: "warning",
  standard: "neutral",
} as const;

/** The priority select of the task forms. */
export function priorityField(t: (key: string) => string): FieldSpec {
  return {
    name: "priority",
    label: t("priority"),
    kind: "select",
    required: true,
    options: TASK_PRIORITIES.map((p) => ({ value: p, label: t(`priorities.${p}`) })),
  };
}

/** The option a lift or project link shows in the task forms; picking it sets both ids. */
export function targetOption(
  t: (key: string) => string,
  hit: Pick<TaskTargetHit, "kind" | "id" | "label" | "hint">,
): LookupOption {
  return {
    key: `${hit.kind}:${hit.id}`,
    label: hit.label,
    hint: hit.hint ?? (hit.kind === "project" ? t("project") : undefined),
    values:
      hit.kind === "elevator"
        ? { elevatorId: hit.id, projectId: null }
        : { elevatorId: null, projectId: hit.id },
  };
}

const DUE_TIMES = Array.from({ length: 96 }, (_, i) => formatMinute(i * 15)).map((v) => ({
  value: v,
  label: v,
}));

/**
 * A due time (optional, on a 15-minute step) and the assignee's reminders
 * before it (ADR-099): shown once there is a day, and reminders once there is a time.
 */
export function dueTimeFields(
  t: (key: string, values?: Record<string, number>) => string,
): FieldSpec[] {
  return [
    {
      name: "dueTime",
      label: t("dueTime"),
      kind: "search",
      hint: t("dueTimeHint"),
      options: DUE_TIMES,
      when: (v) => Boolean(v.dueOn),
    },
    {
      name: "remindBefore",
      label: t("calendar.reminders"),
      kind: "multi",
      hint: t("remindBeforeHint"),
      options: REMINDER_CHOICES.map((m) => ({
        value: String(m),
        label:
          m === 0
            ? t("calendar.remindAtStart")
            : m % 1440 === 0
              ? t("calendar.remindDays", { count: m / 1440 })
              : m % 60 === 0
                ? t("calendar.remindHours", { count: m / 60 })
                : t("calendar.remindMinutes", { count: m }),
      })),
      max: MAX_REMINDERS,
      when: (v) => Boolean(v.dueOn) && Boolean(v.dueTime),
    },
  ];
}

/**
 * The "Elevator or Project" field of the task forms (Max 2026-12-19): a
 * server search whose pick sets `elevatorId` or `projectId` (the schema
 * ignores the field's own `about` value).
 */
export function targetField(t: (key: string) => string, search: TaskTargetSearch): FieldSpec {
  return {
    name: "about",
    label: t("about"),
    kind: "lookup",
    hint: t("aboutHint"),
    lookup: {
      placeholder: t("aboutPlaceholder"),
      clear: { elevatorId: null, projectId: null },
      load: async (q) => {
        const result = await search({ q });
        if (!result.ok) throw new Error(result.problem.code);
        return result.data.map((hit) => targetOption(t, hit));
      },
    },
  };
}

export function TaskDrawer({
  task,
  actions,
  onClose,
}: {
  task: TaskView;
  actions: TaskDrawerActions;
  onClose: () => void;
}) {
  const t = useTranslations("tasks");
  const relink = task.canRelink ? actions.searchTargets : undefined;
  const run = useActionRunner();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [reminding, setReminding] = useState(false);

  const act = async (call: () => Promise<ActionResult<unknown>>, done: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await run(call, done);
    } catch {
      // The problem is already shown.
    } finally {
      setBusy(false);
    }
  };
  const status = (next: "open" | "done" | "cancelled", done: string) =>
    act(() => actions.setStatus({ id: task.id, status: next, version: task.version }), done);
  const open = task.status === "open";

  return (
    <>
      <Drawer open onOpenChange={(o) => !o && onClose()} title={task.title}>
        <div className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge
              domain="task"
              status={task.status === "open" && task.inProgress ? "in_progress" : task.status}
            />
            <Badge tone={PRIORITY_TONE[task.priority]}>{t(`priorities.${task.priority}`)}</Badge>
            {task.overdue ? <Badge tone="danger">{t("overdue")}</Badge> : null}
            {task.canSetDone && open ? (
              <Button
                data-guide="tasks.done"
                size="sm"
                iconLeft={<Check />}
                disabled={busy}
                onClick={() => status("done", t("doneOk"))}
              >
                {t("markDone")}
              </Button>
            ) : null}
            {task.canReopen && !open ? (
              <Button
                size="sm"
                variant="secondary"
                iconLeft={<RotateCcw />}
                disabled={busy}
                onClick={() => status("open", t("reopened"))}
              >
                {t("reopen")}
              </Button>
            ) : null}
            {task.canEdit && open ? (
              <Button
                size="sm"
                variant="secondary"
                iconLeft={<Pencil />}
                onClick={() => setEditing(true)}
              >
                {t("edit")}
              </Button>
            ) : null}
            {open ? (
              <Button
                data-guide="tasks.remind"
                size="sm"
                variant="secondary"
                iconLeft={<BellRing />}
                onClick={() => setReminding(true)}
              >
                {t("remind")}
              </Button>
            ) : null}
            {task.canCancel && open ? (
              <Button
                size="sm"
                variant="ghost"
                iconLeft={<X />}
                disabled={busy}
                onClick={() => status("cancelled", t("cancelledOk"))}
              >
                {t("cancel")}
              </Button>
            ) : null}
          </div>
          <DescriptionList
            columns={2}
            items={[
              { label: t("assignee"), value: task.assignee },
              { label: t("givenBy"), value: task.givenBy },
              {
                label: t("about"),
                value: task.about ? (
                  <Link href={task.about.href} className="text-primary hover:underline">
                    {task.about.label}
                  </Link>
                ) : (
                  "—"
                ),
              },
              {
                label: t("dueOn"),
                value: task.dueOn ? (
                  <span className={task.overdue ? "font-medium text-danger" : undefined}>
                    <DateText value={task.dueOn} />
                  </span>
                ) : (
                  "—"
                ),
              },
              { label: t("source"), value: t(`sources.${task.source}`) },
              { label: t("createdAt"), value: <DateText value={task.createdAt} /> },
              ...(task.description
                ? [{ label: t("descriptionField"), value: task.description, wide: true }]
                : []),
            ]}
          />
          {task.reminders.length > 0 ? (
            <section aria-labelledby={`reminders-${task.id}`} className="flex flex-col gap-2">
              <h3 id={`reminders-${task.id}`} className="text-sm font-semibold">
                {t("reminders")}
              </h3>
              <ul className="flex flex-col gap-2">
                {task.reminders.map((r) => (
                  <li key={r.id} className="text-sm flex flex-wrap items-center gap-2">
                    <span>
                      {r.everyHours % 24 === 0
                        ? t("reminderDays", { name: r.who, count: r.everyHours / 24 })
                        : t("reminderHours", { name: r.who, count: r.everyHours })}
                    </span>
                    <span className="text-muted-foreground">
                      {t("reminderNext")} <DateText value={r.nextAt} format="datetime" />
                    </span>
                    {r.canStop ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        iconLeft={<BellOff />}
                        disabled={busy}
                        onClick={() => act(() => actions.stopReminder({ id: r.id }), t("stopped"))}
                      >
                        {t("stopReminder")}
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <TaskNotes key={task.id} task={task} actions={actions} />
        </div>
      </Drawer>
      {editing ? (
        <SchemaFormDrawer
          open
          onOpenChange={() => setEditing(false)}
          formId="task-edit"
          title={t("edit")}
          schema={updateTaskSchema}
          defaults={{
            id: task.id,
            version: task.version,
            title: task.title,
            description: task.description ?? "",
            dueOn: task.dueOn,
            dueTime: task.dueMinute === null ? null : formatMinute(task.dueMinute),
            remindBefore: task.remindBefore.map(String),
            priority: task.priority,
            // The link travels only when this reader may change it; otherwise the task keeps it.
            ...(relink
              ? {
                  about: task.about
                    ? targetOption(t, {
                        kind: task.about.kind,
                        id: task.about.id,
                        label: task.about.label,
                        hint: null,
                      })
                    : null,
                  elevatorId: task.about?.kind === "elevator" ? task.about.id : null,
                  projectId: task.about?.kind === "project" ? task.about.id : null,
                }
              : {}),
          }}
          fields={[
            { name: "title", label: t("title"), required: true },
            priorityField(t),
            ...(relink ? [targetField(t, relink)] : []),
            { name: "dueOn", label: t("dueOn"), kind: "date" },
            ...dueTimeFields(t),
            { name: "description", label: t("descriptionField"), kind: "textarea" },
          ]}
          action={actions.update}
          success={t("saved")}
        />
      ) : null}
      {reminding ? (
        <SchemaFormDrawer
          open
          onOpenChange={() => setReminding(false)}
          formId="task-remind"
          title={t("remind")}
          intro={t("remindIntro")}
          schema={setTaskReminderSchema}
          defaults={{ taskId: task.id, who: "me", every: 2, unit: "hours" }}
          fields={[
            {
              name: "who",
              label: t("remindWho"),
              kind: "select",
              required: true,
              options: [
                { value: "me", label: t("remindMe") },
                ...(task.canRemindAssignee
                  ? [{ value: "assignee", label: t("remindAssignee", { name: task.assignee }) }]
                  : []),
              ],
            },
            {
              name: "every",
              label: t("remindEvery"),
              kind: "int",
              required: true,
              hint: t("remindEveryHint", { max: MAX_REMIND_HOURS / 24 }),
            },
            {
              name: "unit",
              label: t("remindUnit"),
              kind: "select",
              required: true,
              options: [
                { value: "hours", label: t("units.hours") },
                { value: "days", label: t("units.days") },
              ],
            },
          ]}
          action={actions.setReminder}
          success={t("reminderSet")}
        />
      ) : null}
    </>
  );
}

function TaskNotes({ task, actions }: { task: TaskView; actions: TaskDrawerActions }) {
  const t = useTranslations("tasks");
  const run = useActionRunner();
  const [notes, setNotes] = useState<TaskNoteView[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const { loadNotes } = actions;

  useEffect(() => {
    let live = true;
    loadNotes({ id: task.id })
      .then((result) => {
        if (!live) return;
        if (result.ok) setNotes(result.data);
        else setFailed(true);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [loadNotes, task.id]);

  const add = async () => {
    const text = body.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      await run(() => actions.addNote({ taskId: task.id, body: text }), t("noteAdded"));
      setBody("");
      const result = await loadNotes({ id: task.id });
      if (result.ok) setNotes(result.data);
    } catch {
      // The problem is already shown.
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby={`notes-${task.id}`} className="flex flex-col gap-3">
      <h3 id={`notes-${task.id}`} className="text-sm font-semibold">
        {t("notes")}
      </h3>
      {failed ? (
        <p className="text-sm text-danger">{t("notesFailed")}</p>
      ) : notes === null ? (
        <p className="text-sm text-muted-foreground">{t("notesLoading")}</p>
      ) : notes.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("notesNone")}</p>
      ) : (
        <ol className="flex flex-col gap-3">
          {notes.map((n) => (
            <li key={n.id} className="text-sm rounded-md border border-border p-3">
              <p className="whitespace-pre-wrap">{n.body}</p>
              <p className="text-xs text-muted-foreground mt-1">
                {n.author} · <DateText value={n.createdAt} format="datetime" />
              </p>
            </li>
          ))}
        </ol>
      )}
      <label className="text-sm flex flex-col gap-1">
        <span>{t("newNote")}</span>
        <Textarea
          data-guide="tasks.note"
          value={body}
          maxLength={MAX_NOTE}
          rows={3}
          onChange={(e) => setBody(e.target.value)}
        />
      </label>
      <div>
        <Button
          data-guide="tasks.note-add"
          size="sm"
          disabled={busy || body.trim() === ""}
          onClick={add}
        >
          {t("addNote")}
        </Button>
      </div>
    </section>
  );
}
