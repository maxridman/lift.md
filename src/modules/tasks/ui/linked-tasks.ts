import { listStaff } from "@/modules/identity";
import type { ActorContext } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";

import { listLinkedTasks } from "../service/tasks";
import type { LinkedTaskView } from "./linked-tasks-card";

/** The open tasks of a lift or project as lines for LinkedTasksCard, with the assignees' names. */
export async function linkedTaskViews(
  db: DbExecutor,
  actor: ActorContext,
  about: { elevatorId: string } | { projectId: string },
): Promise<LinkedTaskView[]> {
  const [tasks, staff] = await Promise.all([
    listLinkedTasks(db, actor, about),
    listStaff(db, actor, { permission: "tasks.work" }),
  ]);
  const names = new Map(staff.map((s) => [s.id, s.name]));
  return tasks.map((task) => ({
    id: task.id,
    title: task.title,
    assignee: names.get(task.assigneeId) ?? "—",
    dueOn: task.dueOn,
  }));
}
