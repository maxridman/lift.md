import { listStaff } from "@/modules/identity";
import { listMyTasks } from "@/modules/projects";
import {
  type CalendarItem,
  canSetStatus,
  comparePressing,
  formatMinute,
  listCalendar,
  listTasks,
  type TaskPriority,
} from "@/modules/tasks";
import type { StartTask, TodayItem } from "@/modules/tasks/ui/start-cards";
import { can, type UserActor } from "@/platform/actor";
import { addDays, chisinauInstant, chisinauWall, type IsoDate } from "@/platform/dates";
import type { Db } from "@/platform/db/transaction";

import { aboutLabels } from "../tasks/_lib";

/** The start page's My Tasks and Today (ADR-117); both need `tasks.work`. */

const TASKS_SHOWN = 5;

const dueOf = (dueOn: string | null, today: IsoDate): StartTask["due"] =>
  dueOn === null ? "none" : dueOn < today ? "overdue" : dueOn === today ? "today" : "later";

/** The reader's most pressing open tasks, general and from project boards, and who can be given one. */
export async function loadMyTasks(
  db: Db,
  actor: UserActor,
  today: IsoDate,
  from: (name: string) => string,
) {
  const [general, project, staff] = await Promise.all([
    listTasks(db, actor, { side: "mine", status: "open", limit: 500 }),
    can(actor, "projects.task.work") ? listMyTasks(db, actor, { limit: 200 }) : [],
    listStaff(db, actor, { permission: "tasks.work" }),
  ]);
  const rows = [
    ...general.map((task) => ({
      general: task,
      project: null,
      open: true,
      priority: task.priority as TaskPriority,
      dueOn: task.dueOn,
      createdAt: task.createdAt.toISOString(),
    })),
    ...project.map((row) => ({
      general: null,
      project: row,
      open: true,
      priority: "standard" as const,
      dueOn: row.task.dueOn,
      createdAt: row.task.createdAt.toISOString(),
    })),
  ].sort(comparePressing(today));
  const shown = rows.slice(0, TASKS_SHOWN);
  const about = await aboutLabels(
    actor,
    shown.flatMap((r) => (r.general ? [r.general] : [])),
  );
  const names = new Map(staff.map((s) => [s.id, s.name]));
  const giver = (id: string) => {
    const name = id === actor.userId ? undefined : names.get(id);
    return name ? from(name) : null;
  };
  const tasks = shown.map((r): StartTask => {
    if (r.project) {
      const { task, projectNumber, projectTitle } = r.project;
      return {
        id: task.id,
        version: 0,
        title: task.title,
        detail: `${projectNumber} · ${projectTitle}`,
        dueOn: task.dueOn,
        dueMinute: null,
        due: dueOf(task.dueOn, today),
        href: `/projects/${task.projectId}?task=${task.id}`,
        canSetDone: false,
      };
    }
    const task = r.general;
    return {
      id: task.id,
      version: task.version,
      title: task.title,
      detail: about.get(task.id)?.label ?? giver(task.createdBy),
      dueOn: task.dueOn,
      dueMinute: task.dueMinute,
      due: dueOf(task.dueOn, today),
      href: `/tasks?task=${task.id}`,
      canSetDone: canSetStatus(actor, task, "done"),
    };
  });
  return { tasks, open: rows.length, staff };
}

/** Today's meetings the reader has not declined, and their tasks due at a time today. */
export async function loadToday(db: Db, actor: UserActor, today: IsoDate, now: Date) {
  const items = await listCalendar(db, actor, {
    from: chisinauInstant({ day: today, minute: 0 }).toISOString(),
    to: chisinauInstant({ day: addDays(today, 1), minute: 0 }).toISOString(),
    side: "mine",
    people: [],
  });
  return todayItems(items, actor.userId, today, now);
}

export function todayItems(
  items: readonly CalendarItem[],
  me: string,
  today: IsoDate,
  now: Date,
): TodayItem[] {
  const shown = items.flatMap((item): { minute: number; item: TodayItem }[] => {
    if (item.kind === "meeting") {
      // Someone who manages tasks also reads meetings they are not in: not theirs today.
      if (!item.userIds.includes(me) || item.myAnswer === "not_going") return [];
      const start = chisinauWall(item.start);
      // A meeting that began on an earlier day goes on all day today.
      const timed = !item.allDay && start.day === today;
      return [
        {
          minute: timed ? start.minute : -1,
          item: {
            key: `${item.id}:${item.occurrenceOn}`,
            kind: "meeting",
            time: timed ? formatMinute(start.minute) : null,
            title: item.title,
            location: item.location,
            unanswered: item.myAnswer === "pending" && item.organizerId !== me,
            past: item.end <= now,
            href: `/tasks?view=calendar&meeting=${item.id}`,
          },
        },
      ];
    }
    if (item.kind === "task" && item.dueMinute !== null) {
      return [
        {
          minute: item.dueMinute,
          item: {
            key: item.id,
            kind: "task",
            time: formatMinute(item.dueMinute),
            title: item.title,
            location: null,
            unanswered: false,
            past: item.status === "done",
            href: `/tasks?task=${item.id}`,
          },
        },
      ];
    }
    return [];
  });
  return shown
    .sort((a, b) => a.minute - b.minute || a.item.title.localeCompare(b.item.title))
    .map(({ item }) => item);
}
