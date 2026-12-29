import { getProject } from "@/modules/projects";
import { describeElevators } from "@/modules/register";
import type { Task } from "@/modules/tasks";
import type { TaskView } from "@/modules/tasks/ui/tasks-screen";
import { type ActorContext, can } from "@/platform/actor";
import { getDb } from "@/platform/db";

/** "L10001 · str. Ismail 5" or "PRJ-0004 · title" with links, read with the reader's own rights. */
export async function aboutLabels(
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
