import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor, listStaff } from "@/modules/identity";
import { getProject } from "@/modules/projects";
import { describeElevators } from "@/modules/register";
import { canSetStatus, getTask, listTasks, type Task } from "@/modules/tasks";
import { type TasksSide, TasksScreen, type TaskView } from "@/modules/tasks/ui/tasks-screen";
import { type ActorContext, can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { createTaskAction, setTaskStatusAction, updateTaskAction } from "./actions";

export const dynamic = "force-dynamic";

const SIDES: readonly TasksSide[] = ["mine", "given", "all"];

/** Tasks (ADR-076): given to me, given by me, or everyone's (tasks.manage). */
export default async function TasksPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ side?: string; task?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "tasks.work")) notFound();
  const query = await searchParams;
  const canSeeAll = can(actor, "tasks.manage");
  const db = getDb();
  const me = actor.kind === "user" ? actor.userId : null;
  const asked = SIDES.find((s) => s === query.side) ?? (await sideOf(actor, me, query.task));
  const side = asked === "all" && !canSeeAll ? "mine" : asked;
  const [rows, staff] = await Promise.all([
    listTasks(db, actor, { side, status: "all", limit: 500 }),
    listStaff(db, actor, { permission: "tasks.work" }),
  ]);
  const names = new Map(staff.map((s) => [s.id, s.name]));
  const about = await aboutLabels(actor, rows);
  const tasks: TaskView[] = rows.map((task) => ({
    id: task.id,
    version: task.version,
    title: task.title,
    description: task.description,
    status: task.status as TaskView["status"],
    assignee: names.get(task.assigneeId) ?? "—",
    givenBy: names.get(task.createdBy) ?? "—",
    dueOn: task.dueOn,
    createdAt: task.createdAt.toISOString(),
    doneAt: task.doneAt?.toISOString() ?? null,
    source: task.source as TaskView["source"],
    about: about.get(task.id) ?? null,
    canSetDone: canSetStatus(actor, task, "done"),
    // A cancelled task comes back only through its giver (or tasks.manage).
    canReopen:
      task.status === "cancelled"
        ? canSetStatus(actor, task, "cancelled")
        : canSetStatus(actor, task, "open"),
    canCancel: canSetStatus(actor, task, "cancelled"),
    canEdit: canSeeAll || task.createdBy === me,
  }));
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
        create: createTaskAction,
        update: updateTaskAction,
        setStatus: setTaskStatusAction,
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

/** "L-000123 · str. Ismail 5" or "PRJ-0004 · title" with links, read with the reader's own rights. */
async function aboutLabels(
  actor: ActorContext,
  rows: readonly Task[],
): Promise<Map<string, { label: string; href: string }>> {
  const db = getDb();
  const out = new Map<string, { label: string; href: string }>();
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
          label: `${found.project.number} · ${found.project.title}`,
          href: `/projects/${id}`,
        });
      }
    }
  }
  return out;
}
