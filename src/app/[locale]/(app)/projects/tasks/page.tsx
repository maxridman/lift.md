import { notFound } from "next/navigation";

import { listMyTasks, type Stage } from "@/modules/projects";
import { MyTasksScreen } from "@/modules/projects/ui/my-tasks-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { departmentLabeller, projectsReader, projectStaff } from "../_lib";

export const dynamic = "force-dynamic";

/** Open tasks of the signed-in person or their department (projects.task.work). */
export default async function MyTasksPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await projectsReader(locale);
  if (!can(actor, "projects.task.work")) notFound();
  const db = getDb();
  const [rows, staff, department] = await Promise.all([
    listMyTasks(db, actor, { limit: 200 }),
    projectStaff(actor),
    departmentLabeller(locale),
  ]);
  const names = new Map(staff.map((s) => [s.id, s.name]));
  return (
    <MyTasksScreen
      tasks={rows.map(({ task, projectNumber, projectTitle }) => ({
        id: task.id,
        projectId: task.projectId,
        project: `${projectNumber} · ${projectTitle}`,
        title: task.title,
        stage: task.stage as Stage,
        owner: task.assigneeId
          ? (names.get(task.assigneeId) ?? "—")
          : task.departmentRole
            ? department(task.departmentRole)
            : "—",
        dueOn: task.dueOn,
      }))}
    />
  );
}
