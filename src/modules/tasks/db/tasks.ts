import { and, desc, eq, inArray, ne, or, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import type { TaskStatus } from "../engine/tasks";
import { task } from "./schema";

/** Data access for general tasks (ADR-076). Only this module touches tasks.task. */
export type TaskRow = typeof task.$inferSelect;

export async function selectTask(
  db: DbExecutor,
  id: string,
  opts: { lock?: boolean } = {},
): Promise<TaskRow | undefined> {
  const query = db.select().from(task).where(eq(task.id, id));
  const [row] = await (opts.lock ? query.for("update") : query);
  return row;
}

/** Inserts a task; false when the same message already gave this person one (task_source_assignee_uq). */
export async function insertTask(db: DbExecutor, row: typeof task.$inferInsert): Promise<boolean> {
  const inserted = await db
    .insert(task)
    .values(row)
    .onConflictDoNothing({
      target: [task.sourceRef, task.assigneeId],
      where: sql`${task.sourceRef} IS NOT NULL`,
    })
    .returning({ id: task.id });
  return inserted.length > 0;
}

export async function updateTaskRow(
  db: DbExecutor,
  id: string,
  set: Partial<
    Pick<
      TaskRow,
      | "title"
      | "description"
      | "dueOn"
      | "status"
      | "doneBy"
      | "doneAt"
      | "elevatorId"
      | "projectId"
    >
  >,
  by: string,
  at: Date,
): Promise<void> {
  await db
    .update(task)
    .set({ ...set, updatedBy: by, updatedAt: at, version: sql`${task.version} + 1` })
    .where(eq(task.id, id));
}

export interface TaskFilter {
  /** Tasks given to this person, given by them, or (null) everyone's. */
  person: { userId: string; side: "mine" | "given" | "both" } | null;
  status: TaskStatus | "all";
  elevatorId?: string;
  projectId?: string;
  limit: number;
}

/** Newest first. */
export async function selectTasks(db: DbExecutor, f: TaskFilter): Promise<TaskRow[]> {
  const person = f.person
    ? f.person.side === "mine"
      ? eq(task.assigneeId, f.person.userId)
      : f.person.side === "given"
        ? and(eq(task.createdBy, f.person.userId), ne(task.assigneeId, f.person.userId))
        : or(eq(task.assigneeId, f.person.userId), eq(task.createdBy, f.person.userId))
    : undefined;
  return db
    .select()
    .from(task)
    .where(
      and(
        person,
        f.status === "all" ? undefined : eq(task.status, f.status),
        f.elevatorId ? eq(task.elevatorId, f.elevatorId) : undefined,
        f.projectId ? eq(task.projectId, f.projectId) : undefined,
      ),
    )
    .orderBy(desc(task.createdAt), desc(task.id))
    .limit(f.limit);
}

/** Open or closed tasks a roster entry gave (source roster), locked for update. */
export async function selectRosterTasks(
  db: DbExecutor,
  entryIds: readonly string[],
): Promise<TaskRow[]> {
  if (entryIds.length === 0) return [];
  return db
    .select()
    .from(task)
    .where(and(eq(task.source, "roster"), inArray(task.sourceRef, [...entryIds])))
    .for("update");
}

/** Telegram tasks from these messages still without a lift or project (to link once the report has one). */
export async function selectUnlinkedFromMessages(
  db: DbExecutor,
  messageIds: readonly string[],
): Promise<TaskRow[]> {
  if (messageIds.length === 0) return [];
  return db
    .select()
    .from(task)
    .where(
      and(
        inArray(task.sourceRef, [...messageIds]),
        sql`${task.elevatorId} IS NULL AND ${task.projectId} IS NULL`,
      ),
    );
}
