import { listProjects, type Stage } from "@/modules/projects";
import { ProjectsScreen, type ProjectsView } from "@/modules/projects/ui/projects-screen";
import { describeBuildings } from "@/modules/register";
import { can } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import { getDb } from "@/platform/db";
import { sortByLabel } from "@/ui";

import { createProjectAction } from "./actions";
import { projectsReader, projectStaff, siteLabels } from "./_lib";

export const dynamic = "force-dynamic";

/** Projects as a list or a board by stage (projects.read; creating needs projects.manage). */
export default async function ProjectsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const { locale } = await params;
  const { view } = await searchParams;
  const actor = await projectsReader(locale);
  const db = getDb();
  const canManage = can(actor, "projects.manage");
  const today = todayInChisinau(new Date());
  const [projects, overdue, staff] = await Promise.all([
    listProjects(db, actor, { limit: 500 }),
    listProjects(db, actor, { overdueOn: today, limit: 500 }),
    projectStaff(actor),
  ]);
  const overdueIds = new Set(overdue.map((p) => p.id));
  const sites = await siteLabels(
    actor,
    projects.map((p) => p.buildingId),
  );
  const names = new Map(staff.map((s) => [s.id, s.name]));
  // Every active building, for "New Project" (needs register.read, which every office role has).
  const pickable =
    canManage && can(actor, "register.read") ? await describeBuildings(db, actor) : [];
  return (
    <ProjectsScreen
      view={(view === "board" ? "board" : "list") satisfies ProjectsView}
      projects={projects.map((p) => ({
        id: p.id,
        number: p.number,
        title: p.title,
        site: sites.get(p.buildingId) ?? "—",
        stage: p.currentStage as Stage,
        status: p.status as never,
        manager: p.managerId ? (names.get(p.managerId) ?? "—") : null,
        plannedEnd: p.plannedEnd,
        overdue: overdueIds.has(p.id),
      }))}
      sites={pickable.map((b) => ({
        value: `${b.clientId}:${b.id}`,
        label: `${b.clientName} · ${b.addressLine}`,
        hint: b.locality,
      }))}
      managers={sortByLabel(staff.map((s) => ({ value: s.id, label: s.name })))}
      canManage={canManage}
      create={createProjectAction}
    />
  );
}
