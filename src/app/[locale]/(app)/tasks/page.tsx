import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor, listStaff } from "@/modules/identity";
import { getProject, listMyTasks } from "@/modules/projects";
import { describeElevators } from "@/modules/register";
import {
  canSetStatus,
  compareTasks,
  describeTaskExtras,
  getTask,
  isOverdue,
  listTasks,
  type Task,
  type TaskPriority,
} from "@/modules/tasks";
import { CalendarScreen } from "@/modules/tasks/ui/calendar-screen";
import { type TasksSide, TasksScreen, type TaskView } from "@/modules/tasks/ui/tasks-screen";
import { type ActorContext, can } from "@/platform/actor";
import { type IsoDate, todayInChisinau } from "@/platform/dates";
import { CALENDAR_VIEWS, type CalendarView } from "@/ui";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { departmentLabeller } from "../projects/_lib";
import {
  answerMeetingAction,
  cancelMeetingAction,
  createMeetingAction,
  findBusyAction,
  getMeetingAction,
  listCalendarAction,
  moveMeetingAction,
  rescheduleTaskAction,
  searchMeetingTargetsAction,
  setMeetingRemindersAction,
  updateMeetingAction,
  addTaskNoteAction,
  createTaskAction,
  loadTaskNotesAction,
  searchTaskTargetsAction,
  setTaskReminderAction,
  setTaskStatusAction,
  stopTaskReminderAction,
  updateTaskAction,
} from "./actions";

export const dynamic = "force-dynamic";

const SIDES: readonly TasksSide[] = ["mine", "given", "all"];

/**
 * Tasks (ADR-076, ADR-083): given to me, given by me, or everyone's
 * (tasks.manage). "Given to Me" also lists my open project board tasks
 * (projects.task.work), which open on their project (CRM revision 2 PR F).
 */
export default async function TasksPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{
    side?: string;
    task?: string;
    view?: string;
    cv?: string;
    d?: string;
    meeting?: string;
  }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "tasks.work")) notFound();
  const query = await searchParams;
  const canSeeAll = can(actor, "tasks.manage");
  const db = getDb();
  const me = actor.kind === "user" ? actor.userId : null;
  if (query.view === "calendar" || query.meeting) {
    return calendarPage(actor, me, locale, query);
  }
  const asked = SIDES.find((s) => s === query.side) ?? (await sideOf(actor, me, query.task));
  const side = asked === "all" && !canSeeAll ? "mine" : asked;
  const [rows, staff, projectTasks, department] = await Promise.all([
    listTasks(db, actor, { side, status: "all", limit: 500 }),
    listStaff(db, actor, { permission: "tasks.work" }),
    side === "mine" && can(actor, "projects.task.work")
      ? listMyTasks(db, actor, { limit: 200 })
      : Promise.resolve([]),
    departmentLabeller(locale),
  ]);
  const names = new Map(staff.map((s) => [s.id, s.name]));
  const [about, extras] = await Promise.all([
    aboutLabels(actor, rows),
    describeTaskExtras(db, actor, { taskIds: rows.map((r) => r.id) }),
  ]);
  const today = todayInChisinau(new Date());
  const canReadProcurement = can(actor, "procurement.read");
  const canLink = can(actor, "register.read") || can(actor, "projects.read");
  const general: TaskView[] = rows.map((task) => {
    const extra = extras.get(task.id);
    const note = extra?.latestNote;
    const mayEdit = canSeeAll || task.createdBy === me;
    const linked = task.elevatorId !== null || task.projectId !== null;
    return {
      id: task.id,
      version: task.version,
      title: task.title,
      description: task.description,
      status: task.status as TaskView["status"],
      inProgress: task.status === "open" && task.startedAt !== null,
      assignee: names.get(task.assigneeId) ?? "—",
      givenBy: names.get(task.createdBy) ?? "—",
      dueOn: task.dueOn,
      dueMinute: task.dueMinute,
      remindBefore: task.remindBefore,
      createdAt: task.createdAt.toISOString(),
      doneAt: task.doneAt?.toISOString() ?? null,
      source: task.source as TaskView["source"],
      priority: task.priority as TaskPriority,
      overdue: isOverdue(task, today),
      about: about.get(task.id) ?? null,
      // A buyer's task opens its purchase request (PR G).
      href:
        task.source === "purchase" && task.sourceRef && canReadProcurement
          ? `/procurement/requests/${task.sourceRef}`
          : null,
      latestNote: note
        ? {
            body: note.body,
            author: names.get(note.createdBy) ?? "—",
            createdAt: note.createdAt.toISOString(),
          }
        : null,
      notes: extra?.notes ?? 0,
      reminders: (extra?.reminders ?? []).map((r) => ({
        id: r.id,
        who: names.get(r.userId) ?? "—",
        everyHours: r.everyHours,
        nextAt: r.nextAt.toISOString(),
        canStop: canSeeAll || r.userId === me || r.createdBy === me || task.createdBy === me,
      })),
      canSetDone: canSetStatus(actor, task, "done"),
      // A cancelled task comes back only through its giver (or tasks.manage).
      canReopen:
        task.status === "cancelled"
          ? canSetStatus(actor, task, "cancelled")
          : canSetStatus(actor, task, "open"),
      canCancel: canSetStatus(actor, task, "cancelled"),
      canEdit: mayEdit,
      // A link this reader can't see stays as it is (the edit form leaves it out).
      canRelink: mayEdit && canLink && (!linked || about.has(task.id)),
      canRemindAssignee: mayEdit && task.assigneeId !== me,
    };
  });
  // Project board tasks keep their own fields; they open on their project.
  const project: TaskView[] = projectTasks.map(({ task, projectNumber, projectTitle }) => ({
    id: task.id,
    version: 0,
    title: task.title,
    description: null,
    status: "open",
    assignee: task.assigneeId
      ? (names.get(task.assigneeId) ?? "—")
      : task.departmentRole
        ? department(task.departmentRole)
        : "—",
    givenBy: "—",
    dueOn: task.dueOn,
    dueMinute: null,
    remindBefore: [],
    createdAt: task.createdAt.toISOString(),
    doneAt: null,
    source: "project",
    priority: "standard",
    overdue: isOverdue({ status: "open", dueOn: task.dueOn }, today),
    about: {
      kind: "project",
      id: task.projectId,
      label: `${projectNumber} · ${projectTitle}`,
      href: `/projects/${task.projectId}`,
    },
    href: `/projects/${task.projectId}?task=${task.id}`,
    latestNote: null,
    notes: 0,
    reminders: [],
    canSetDone: false,
    canReopen: false,
    canCancel: false,
    canEdit: false,
    canRelink: false,
    canRemindAssignee: false,
  }));
  const tasks = [...general, ...project].sort((a, b) =>
    compareTasks({ ...a, open: a.status === "open" }, { ...b, open: b.status === "open" }),
  );
  const taskId = query.task && tasks.some((x) => x.id === query.task) ? query.task : null;
  return (
    <TasksScreen
      key={taskId ?? "none"}
      side={side}
      tasks={tasks}
      counts={{ [side]: tasks.filter((x) => x.status === "open").length }}
      canSeeAll={canSeeAll}
      assignees={staff
        .map((s) => ({ value: s.id, label: s.name }))
        .sort((a, b) => a.label.localeCompare(b.label, locale))}
      openTaskId={taskId}
      actions={{
        ...(canLink ? { searchTargets: searchTaskTargetsAction } : {}),
        create: createTaskAction,
        update: updateTaskAction,
        setStatus: setTaskStatusAction,
        addNote: addTaskNoteAction,
        loadNotes: loadTaskNotesAction,
        setReminder: setTaskReminderAction,
        stopReminder: stopTaskReminderAction,
      }}
    />
  );
}

const UUID = /^[0-9a-f-]{36}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The calendar view (ADR-099): its items load through actions as the user moves. */
async function calendarPage(
  actor: ActorContext,
  me: string | null,
  locale: string,
  query: { side?: string; cv?: string; d?: string; meeting?: string },
) {
  const staff = await listStaff(getDb(), actor, { permission: "tasks.work" });
  const view = CALENDAR_VIEWS.find((v) => v === query.cv) ?? null;
  const date: IsoDate =
    query.d && DAY.test(query.d) && !Number.isNaN(Date.parse(query.d))
      ? query.d
      : todayInChisinau(new Date());
  const canLink = can(actor, "register.read") || can(actor, "projects.read");
  return (
    <CalendarScreen
      initialView={view as CalendarView | null}
      initialDate={date}
      side={query.side === "given" ? "given" : "mine"}
      staff={staff
        .map((s) => ({ value: s.id, label: s.name }))
        .sort((a, b) => a.label.localeCompare(b.label, locale))}
      self={me}
      openMeetingId={query.meeting && UUID.test(query.meeting) ? query.meeting : null}
      actions={{
        list: listCalendarAction,
        reschedule: rescheduleTaskAction,
        move: moveMeetingAction,
        get: getMeetingAction,
        create: createMeetingAction,
        update: updateMeetingAction,
        cancel: cancelMeetingAction,
        answer: answerMeetingAction,
        setReminders: setMeetingRemindersAction,
        findBusy: findBusyAction,
        ...(canLink ? { searchTargets: searchMeetingTargetsAction } : {}),
      }}
    />
  );
}

/** A link to one task (the bell, a lift page) opens the tab that holds it. */
async function sideOf(
  actor: ActorContext,
  me: string | null,
  taskId: string | undefined,
): Promise<TasksSide> {
  if (!taskId || !/^[0-9a-f-]{36}$/.test(taskId)) return "mine";
  const task = await getTask(getDb(), actor, { id: taskId }).catch(() => null);
  if (!task || task.assigneeId === me) return "mine";
  return task.createdBy === me ? "given" : "all";
}

/** "L10001 · str. Ismail 5" or "PRJ-0004 · title" with links, read with the reader's own rights. */
async function aboutLabels(
  actor: ActorContext,
  rows: readonly Task[],
): Promise<Map<string, NonNullable<TaskView["about"]>>> {
  const db = getDb();
  const out = new Map<string, NonNullable<TaskView["about"]>>();
  const elevatorIds = [...new Set(rows.flatMap((r) => (r.elevatorId ? [r.elevatorId] : [])))];
  if (elevatorIds.length > 0 && can(actor, "register.read")) {
    const lifts = new Map(
      (await describeElevators(db, actor, { ids: elevatorIds.slice(0, 500) })).map((l) => [
        l.id,
        l,
      ]),
    );
    for (const r of rows) {
      const lift = r.elevatorId ? lifts.get(r.elevatorId) : undefined;
      if (lift) {
        out.set(r.id, {
          kind: "elevator",
          id: lift.id,
          label: `${lift.internalCode} · ${lift.address}`,
          href: `/register/elevators/${lift.id}`,
        });
      }
    }
  }
  const projectIds = [...new Set(rows.flatMap((r) => (r.projectId ? [r.projectId] : [])))];
  if (projectIds.length > 0 && can(actor, "projects.read")) {
    for (const id of projectIds.slice(0, 50)) {
      const found = await getProject(db, actor, { id }).catch(() => null);
      if (!found) continue;
      for (const r of rows.filter((x) => x.projectId === id)) {
        out.set(r.id, {
          kind: "project",
          id,
          label: `${found.project.number} · ${found.project.title}`,
          href: `/projects/${id}`,
        });
      }
    }
  }
  return out;
}
