import { and, asc, desc, eq, ilike, lt, or, sql, type SQL } from "drizzle-orm";

import { type DbExecutor, likeEscape, type Tx } from "@/platform/db/transaction";

import type { ProjectStatus, Stage } from "../engine/stages";
import { project, projectEvent, projectStage, STAGES, task } from "./schema";

/** Data access for projects, their stages and history (M4 phase 1). */

export type ProjectRow = typeof project.$inferSelect;
export type ProjectStageRow = typeof projectStage.$inferSelect;
export type ProjectEventRow = typeof projectEvent.$inferSelect;

/** PRJ-0001, PRJ-0002, ... from a sequence (a rolled-back create leaves a gap). */
export async function nextProjectNumber(tx: Tx): Promise<string> {
  const { rows } = await tx.execute<{ n: string }>(
    sql`SELECT nextval('projects.project_number_seq')::text AS n`,
  );
  return `PRJ-${rows[0]!.n.padStart(4, "0")}`;
}

export async function insertProject(
  tx: Tx,
  row: typeof project.$inferInsert,
  stageIds: readonly string[],
  at: Date,
): Promise<void> {
  await tx.insert(project).values(row);
  await tx.insert(projectStage).values(
    STAGES.map((kind, i) => ({
      id: stageIds[i]!,
      projectId: row.id,
      kind,
      startedAt: kind === row.currentStage ? at : null,
    })),
  );
}

export async function selectProject(
  db: DbExecutor,
  id: string,
  opts: { lock?: boolean } = {},
): Promise<ProjectRow | undefined> {
  const query = db.select().from(project).where(eq(project.id, id));
  const [row] = await (opts.lock ? query.for("update") : query);
  return row;
}

/** The project made for a sales contract, if any (one per contract, M6 phase 6). */
export async function selectProjectOfSalesContract(
  db: DbExecutor,
  salesContractId: string,
): Promise<ProjectRow | undefined> {
  const [row] = await db
    .select()
    .from(project)
    .where(eq(project.salesContractId, salesContractId))
    .limit(1);
  return row;
}

export async function updateProjectRow(
  tx: Tx,
  id: string,
  set: Partial<
    Pick<
      ProjectRow,
      | "title"
      | "managerId"
      | "plannedStart"
      | "plannedEnd"
      | "description"
      | "currentStage"
      | "status"
      | "statusReason"
    >
  >,
  by: string,
  at: Date,
): Promise<void> {
  await tx
    .update(project)
    .set({ ...set, updatedBy: by, updatedAt: at, version: sql`${project.version} + 1` })
    .where(eq(project.id, id));
}

export async function selectStages(db: DbExecutor, projectId: string): Promise<ProjectStageRow[]> {
  const rows = await db.select().from(projectStage).where(eq(projectStage.projectId, projectId));
  return rows.sort((a, b) => STAGES.indexOf(a.kind as Stage) - STAGES.indexOf(b.kind as Stage));
}

export async function completeStage(tx: Tx, projectId: string, kind: Stage, by: string, at: Date) {
  await tx
    .update(projectStage)
    .set({ completedAt: at, completedBy: by })
    .where(and(eq(projectStage.projectId, projectId), eq(projectStage.kind, kind)));
}

/** Starts a stage; a stage started before keeps its first start. */
export async function startStage(tx: Tx, projectId: string, kind: Stage, at: Date) {
  await tx
    .update(projectStage)
    .set({ startedAt: sql`coalesce(${projectStage.startedAt}, ${at.toISOString()}::timestamptz)` })
    .where(and(eq(projectStage.projectId, projectId), eq(projectStage.kind, kind)));
}

export async function reopenStage(tx: Tx, projectId: string, kind: Stage) {
  await tx
    .update(projectStage)
    .set({ completedAt: null, completedBy: null })
    .where(and(eq(projectStage.projectId, projectId), eq(projectStage.kind, kind)));
}

export async function insertProjectEvent(db: DbExecutor, row: typeof projectEvent.$inferInsert) {
  await db.insert(projectEvent).values(row);
}

export interface ProjectFilter {
  status?: ProjectStatus;
  stage?: Stage;
  clientId?: string;
  managerId?: string;
  /** Number or title. */
  q?: string;
  /** Open projects only (active or on hold). */
  open?: boolean;
  /** Open projects with an open task due before this day (the overview's "tasks overdue"). */
  overdueOn?: string;
  limit: number;
}

export async function selectProjects(db: DbExecutor, f: ProjectFilter): Promise<ProjectRow[]> {
  const where: SQL[] = [];
  if (f.status) where.push(eq(project.status, f.status));
  if (f.open) where.push(sql`${project.status} IN ('active', 'on_hold')`);
  if (f.stage) where.push(eq(project.currentStage, f.stage));
  if (f.overdueOn) {
    where.push(sql`${project.status} IN ('active', 'on_hold')`);
    where.push(sql`EXISTS (SELECT 1 FROM ${task} t WHERE t.project_id = ${project.id}
      AND t.status = 'open' AND t.due_on < ${f.overdueOn}::date)`);
  }
  if (f.clientId) where.push(eq(project.clientId, f.clientId));
  if (f.managerId) where.push(eq(project.managerId, f.managerId));
  if (f.q) {
    const like = `%${likeEscape(f.q)}%`;
    where.push(or(ilike(project.number, like), ilike(project.title, like))!);
  }
  return db
    .select()
    .from(project)
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(project.createdAt), asc(project.id))
    .limit(f.limit);
}

/** History newest first; `before` pages by event id. */
export async function selectProjectEvents(
  db: DbExecutor,
  projectId: string,
  opts: { before?: number; limit: number },
): Promise<ProjectEventRow[]> {
  return db
    .select()
    .from(projectEvent)
    .where(
      and(
        eq(projectEvent.projectId, projectId),
        opts.before !== undefined ? lt(projectEvent.id, opts.before) : undefined,
      ),
    )
    .orderBy(desc(projectEvent.id))
    .limit(opts.limit);
}

export interface CompletedInstallationRow {
  id: string;
  number: string;
  title: string;
  completedAt: Date;
  /** Assignees of the project's installation-stage tasks. */
  assigneeIds: string[];
}

/**
 * Projects whose installation stage was completed in [from, to), with the
 * people assigned to installation tasks (payroll bonus suggestions, M8).
 * Optionally only some projects.
 */
export async function selectCompletedInstallations(
  db: DbExecutor,
  range: { from: Date; to: Date; projectIds?: readonly string[] },
): Promise<CompletedInstallationRow[]> {
  if (range.projectIds?.length === 0) return [];
  const only =
    range.projectIds === undefined
      ? sql`true`
      : sql`p.id IN (${sql.join(
          range.projectIds.map((id) => sql`${id}::uuid`),
          sql`, `,
        )})`;
  const { rows } = await db.execute<{
    id: string;
    number: string;
    title: string;
    completed_at: Date | string;
    assignee_ids: string[] | null;
  }>(sql`
    SELECT p.id, p.number, p.title, s.completed_at,
           array_agg(DISTINCT t.assignee_id) FILTER (WHERE t.assignee_id IS NOT NULL) AS assignee_ids
      FROM projects.project p
      JOIN projects.project_stage s ON s.project_id = p.id AND s.kind = 'installation'
      LEFT JOIN projects.task t ON t.project_id = p.id AND t.stage = 'installation'
     WHERE s.completed_at >= ${range.from.toISOString()} AND s.completed_at < ${range.to.toISOString()}
       AND ${only}
     GROUP BY p.id, p.number, p.title, s.completed_at
     ORDER BY s.completed_at, p.number`);
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    title: r.title,
    completedAt: new Date(r.completed_at),
    assigneeIds: (r.assignee_ids ?? []).sort(),
  }));
}
