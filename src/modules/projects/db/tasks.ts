import { and, asc, desc, eq, gt, gte, inArray, isNull, or, sql } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import type { Stage } from "../engine/stages";
import { project, projectFile, task, taskComment } from "./schema";

/**
 * Data access for board tasks, their comments and project files (M4 phase 2).
 * Positions are dense per column (0, 1, 2, ...); every change to them runs
 * under the project row lock, so two moves never interleave.
 */

export type TaskRow = typeof task.$inferSelect;
export type TaskCommentRow = typeof taskComment.$inferSelect;
export type ProjectFileRow = typeof projectFile.$inferSelect;

export async function selectTask(
  db: DbExecutor,
  id: string,
  opts: { lock?: boolean } = {},
): Promise<TaskRow | undefined> {
  const query = db.select().from(task).where(eq(task.id, id));
  const [row] = await (opts.lock ? query.for("update") : query);
  return row;
}

export async function countColumn(tx: Tx, projectId: string, stage: Stage): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(task)
    .where(and(eq(task.projectId, projectId), eq(task.stage, stage)));
  return row?.n ?? 0;
}

export async function insertTask(tx: Tx, row: typeof task.$inferInsert): Promise<void> {
  await tx.insert(task).values(row);
}

export async function updateTaskRow(
  tx: Tx,
  id: string,
  set: Partial<
    Pick<
      TaskRow,
      | "title"
      | "description"
      | "dueOn"
      | "assigneeId"
      | "departmentRole"
      | "status"
      | "doneBy"
      | "doneAt"
      | "stage"
      | "position"
    >
  >,
  by: string,
  at: Date,
): Promise<void> {
  await tx
    .update(task)
    .set({ ...set, updatedBy: by, updatedAt: at, version: sql`${task.version} + 1` })
    .where(eq(task.id, id));
}

/** Closes the gap a task leaves in its column. */
export async function closeGap(tx: Tx, projectId: string, stage: Stage, position: number) {
  await tx
    .update(task)
    .set({ position: sql`${task.position} - 1` })
    .where(and(eq(task.projectId, projectId), eq(task.stage, stage), gt(task.position, position)));
}

/** Opens a gap at `position` in a column. */
export async function openGap(tx: Tx, projectId: string, stage: Stage, position: number) {
  await tx
    .update(task)
    .set({ position: sql`${task.position} + 1` })
    .where(and(eq(task.projectId, projectId), eq(task.stage, stage), gte(task.position, position)));
}

/** The board: every task of a project by column and position. */
export async function selectBoard(db: DbExecutor, projectId: string): Promise<TaskRow[]> {
  return db
    .select()
    .from(task)
    .where(eq(task.projectId, projectId))
    .orderBy(asc(task.stage), asc(task.position));
}

export interface MyTaskRow {
  task: TaskRow;
  projectNumber: string;
  projectTitle: string;
}

/** Open tasks of one person or their department, on projects that are not closed. */
export async function selectMyTasks(
  db: DbExecutor,
  userId: string,
  role: string,
  limit: number,
): Promise<MyTaskRow[]> {
  return db
    .select({ task, projectNumber: project.number, projectTitle: project.title })
    .from(task)
    .innerJoin(project, eq(project.id, task.projectId))
    .where(
      and(
        eq(task.status, "open"),
        inArray(project.status, ["active", "on_hold"]),
        or(
          eq(task.assigneeId, userId),
          and(isNull(task.assigneeId), eq(task.departmentRole, role)),
        ),
      ),
    )
    .orderBy(sql`${task.dueOn} ASC NULLS LAST`, asc(task.createdAt))
    .limit(limit);
}

export async function insertComment(tx: Tx, row: typeof taskComment.$inferInsert): Promise<void> {
  await tx.insert(taskComment).values(row);
}

export async function selectComment(
  db: DbExecutor,
  id: string,
  opts: { lock?: boolean } = {},
): Promise<TaskCommentRow | undefined> {
  const query = db.select().from(taskComment).where(eq(taskComment.id, id));
  const [row] = await (opts.lock ? query.for("update") : query);
  return row;
}

export async function hideComment(tx: Tx, id: string, at: Date): Promise<void> {
  await tx.update(taskComment).set({ deletedAt: at }).where(eq(taskComment.id, id));
}

/** A task's comments, oldest first; hidden ones keep their place without text. */
export async function selectComments(db: DbExecutor, taskId: string): Promise<TaskCommentRow[]> {
  return db
    .select()
    .from(taskComment)
    .where(eq(taskComment.taskId, taskId))
    .orderBy(asc(taskComment.createdAt), asc(taskComment.id))
    .limit(500);
}

export async function insertProjectFiles(
  tx: Tx,
  rows: (typeof projectFile.$inferInsert)[],
): Promise<void> {
  if (rows.length > 0) await tx.insert(projectFile).values(rows);
}

/** Which of these files a project already holds. */
export async function selectLinkedProjectFiles(db: DbExecutor, fileIds: readonly string[]) {
  if (fileIds.length === 0) return [];
  const rows = await db
    .select({ fileId: projectFile.fileId })
    .from(projectFile)
    .where(inArray(projectFile.fileId, [...fileIds]));
  return rows.map((r) => r.fileId);
}

/** Files of a project (task ids say which task each belongs to), newest first. */
export async function selectProjectFiles(
  db: DbExecutor,
  projectId: string,
): Promise<ProjectFileRow[]> {
  return db
    .select()
    .from(projectFile)
    .where(eq(projectFile.projectId, projectId))
    .orderBy(desc(projectFile.createdAt))
    .limit(500);
}

/** Files of one task. */
export async function selectTaskFiles(db: DbExecutor, taskId: string): Promise<ProjectFileRow[]> {
  return db
    .select()
    .from(projectFile)
    .where(eq(projectFile.taskId, taskId))
    .orderBy(desc(projectFile.createdAt));
}
