import { and, asc, desc, eq, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import type { DbExecutor } from "@/platform/db/transaction";

import type { TaskStatus } from "../engine/tasks";
import { task, taskNote, taskReminder } from "./schema";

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
      | "dueMinute"
      | "remindBefore"
      | "priority"
      | "status"
      | "doneBy"
      | "doneAt"
      | "elevatorId"
      | "projectId"
      | "assigneeId"
      | "startedBy"
      | "startedAt"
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

/** The task one source (a Telegram message) already gave this person, if any. */
export async function selectTaskBySourceAssignee(
  db: DbExecutor,
  sourceRef: string,
  assigneeId: string,
): Promise<TaskRow | undefined> {
  const [row] = await db
    .select()
    .from(task)
    .where(and(eq(task.sourceRef, sourceRef), eq(task.assigneeId, assigneeId)))
    .limit(1);
  return row;
}

/** These tasks (unknown ids are left out). */
export async function selectTasksByIds(db: DbExecutor, ids: readonly string[]): Promise<TaskRow[]> {
  if (ids.length === 0) return [];
  return db
    .select()
    .from(task)
    .where(inArray(task.id, [...ids]));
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
export async function selectSourceTasks(
  db: DbExecutor,
  source: "roster" | "purchase",
  refs: readonly string[],
): Promise<TaskRow[]> {
  if (refs.length === 0) return [];
  return db
    .select()
    .from(task)
    .where(and(eq(task.source, source), inArray(task.sourceRef, [...refs])))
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

// ---- Notes and reminders (CRM revision 2 PR F, ADR-083) ----

export type TaskNoteRow = typeof taskNote.$inferSelect;
export type TaskReminderRow = typeof taskReminder.$inferSelect;

export async function insertNote(db: DbExecutor, row: typeof taskNote.$inferInsert): Promise<void> {
  await db.insert(taskNote).values(row);
}

/** A task's notes, oldest first (at most `limit`, the newest ones). */
export async function selectNotes(
  db: DbExecutor,
  taskId: string,
  limit: number,
): Promise<TaskNoteRow[]> {
  const rows = await db
    .select()
    .from(taskNote)
    .where(eq(taskNote.taskId, taskId))
    .orderBy(desc(taskNote.createdAt), desc(taskNote.id))
    .limit(limit);
  return rows.reverse();
}

/** The newest note of each task, with how many it has. */
export async function selectLatestNotes(
  db: DbExecutor,
  taskIds: readonly string[],
): Promise<Map<string, { note: TaskNoteRow; count: number }>> {
  if (taskIds.length === 0) return new Map();
  const { rows } = await db.execute<{
    id: string;
    task_id: string;
    body: string;
    created_by: string;
    created_at: string;
    count: number;
  }>(sql`
    SELECT DISTINCT ON (n.task_id) n.id, n.task_id, n.body, n.created_by,
           to_json(n.created_at) #>> '{}' AS created_at,
           count(*) OVER (PARTITION BY n.task_id)::int AS count
      FROM tasks.task_note n
     WHERE n.task_id IN (${sql.join(
       taskIds.map((id) => sql`${id}::uuid`),
       sql`, `,
     )})
     ORDER BY n.task_id, n.created_at DESC, n.id DESC`);
  return new Map(
    rows.map((r) => [
      r.task_id,
      {
        note: {
          id: r.id,
          taskId: r.task_id,
          body: r.body,
          createdBy: r.created_by,
          createdAt: new Date(r.created_at),
        },
        count: Number(r.count),
      },
    ]),
  );
}

export async function insertReminder(
  db: DbExecutor,
  row: typeof taskReminder.$inferInsert,
): Promise<void> {
  await db.insert(taskReminder).values(row);
}

/** Running reminders on these tasks (all people), locked when asked. */
export async function selectRunningReminders(
  db: DbExecutor,
  taskIds: readonly string[],
  opts: { lock?: boolean } = {},
): Promise<TaskReminderRow[]> {
  if (taskIds.length === 0) return [];
  const query = db
    .select()
    .from(taskReminder)
    .where(and(inArray(taskReminder.taskId, [...taskIds]), isNull(taskReminder.stoppedAt)))
    .orderBy(asc(taskReminder.createdAt));
  return opts.lock ? query.for("update") : query;
}

export async function selectReminder(
  db: DbExecutor,
  id: string,
  opts: { lock?: boolean } = {},
): Promise<TaskReminderRow | undefined> {
  const query = db.select().from(taskReminder).where(eq(taskReminder.id, id));
  const [row] = await (opts.lock ? query.for("update") : query);
  return row;
}

export async function stopReminders(
  db: DbExecutor,
  ids: readonly string[],
  by: string,
  at: Date,
): Promise<void> {
  if (ids.length === 0) return;
  await db
    .update(taskReminder)
    .set({ stoppedAt: at, stoppedBy: by })
    .where(and(inArray(taskReminder.id, [...ids]), isNull(taskReminder.stoppedAt)));
}

/**
 * Running reminders due by `now` on open tasks, oldest first, locked and
 * skipped by a parallel run (one bell per reminder per turn).
 */
export async function selectDueReminders(
  db: DbExecutor,
  now: Date,
  limit: number,
): Promise<(TaskReminderRow & { title: string; dueOn: string | null })[]> {
  // Postgres refuses a schema-qualified name in FOR UPDATE OF, so the
  // reminder table is aliased and locked by its alias.
  const r = alias(taskReminder, "due_reminder");
  const rows = await db
    .select({ reminder: r, title: task.title, dueOn: task.dueOn })
    .from(r)
    .innerJoin(task, eq(task.id, r.taskId))
    .where(and(isNull(r.stoppedAt), lte(r.nextAt, now), eq(task.status, "open")))
    .orderBy(asc(r.nextAt))
    .limit(limit)
    .for("update", { of: r, skipLocked: true });
  return rows.map((row) => ({ ...row.reminder, title: row.title, dueOn: row.dueOn }));
}

export async function markReminderSent(db: DbExecutor, id: string, nextAt: Date): Promise<void> {
  await db
    .update(taskReminder)
    .set({ nextAt, sentCount: sql`${taskReminder.sentCount} + 1` })
    .where(eq(taskReminder.id, id));
}
