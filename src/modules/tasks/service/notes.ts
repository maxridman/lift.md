import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { notifyUsers } from "@/modules/notifications";
import { actingUser, type ActorContext, authorize, can, systemActor } from "@/platform/actor";
import { chisinauHour, chisinauTimeOn, todayInChisinau, addDays } from "@/platform/dates";
import { type DbExecutor, inTransaction } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, Forbidden, NotFound } from "@/platform/problem";

import {
  insertNote,
  insertReminder,
  markReminderSent,
  selectDueReminders,
  selectLatestNotes,
  selectNotes,
  selectReminder,
  selectRunningReminders,
  selectTask,
  selectTasksByIds,
  stopReminders,
  type TaskNoteRow,
  type TaskReminderRow,
  type TaskRow,
} from "../db/tasks";
import { nextReminderAt, REMIND_FROM_HOUR, REMIND_UNTIL_HOUR } from "../engine/tasks";
import {
  addTaskNoteSchema,
  setTaskReminderSchema,
  stopTaskReminderSchema,
  taskIdSchema,
} from "../schemas";
import { canSee, emitTaskNotice } from "./tasks";

/*
 * Notes and reminders on general tasks (CRM revision 2 PR F, ADR-083).
 * Whoever may see a task (its person, its giver, tasks.manage) adds notes;
 * a reminder rings the bell of one person every N hours between 08:00 and
 * 20:00 Chisinau until the task closes or someone stops it. Every change
 * writes an audit row in the same transaction.
 */

export interface Deps {
  now?: () => Date;
  /** The worker logs a reminder that failed (the others still ring). */
  onError?: (reminderId: string, error: unknown) => void;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

const WORK = "tasks.work" as const;
const MANAGE = "tasks.manage" as const;
const NOTES_SHOWN = 200;
const REMINDERS_PER_RUN = 500;

/** The Chisinau window the reminders keep to (the engine has no time zone data). */
const CHISINAU_WINDOW = {
  hourOf: chisinauHour,
  nextWindowStart: (d: Date) => {
    const today = todayInChisinau(d);
    const day = chisinauHour(d) < REMIND_FROM_HOUR ? today : addDays(today, 1);
    return chisinauTimeOn(day, REMIND_FROM_HOUR);
  },
};

async function visibleTask(
  db: DbExecutor,
  ctx: ActorContext,
  id: string,
  opts: { lock?: boolean } = {},
): Promise<TaskRow> {
  const row = await selectTask(db, id, opts);
  if (!row || !canSee(ctx, row)) throw new NotFound();
  return row;
}

export async function addTaskNote(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof addTaskNoteSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, WORK);
  const data = addTaskNoteSchema.parse(input);
  const by = actingUser(ctx, WORK);
  const at = clock(deps);
  const id = newId(at);
  await inTransaction(db, async (tx) => {
    await visibleTask(tx, ctx, data.taskId, { lock: true });
    await insertNote(tx, {
      id,
      taskId: data.taskId,
      body: data.body,
      createdBy: by,
      createdAt: at,
    });
    await recordAudit(tx, ctx, {
      action: "tasks.task.note",
      entityType: "task",
      entityId: data.taskId,
      before: null,
      after: { noteId: id, length: data.body.length },
    });
  });
  return { id };
}

/** A task's notes, oldest first (the newest 200). */
export async function listTaskNotes(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof taskIdSchema>,
): Promise<TaskNoteRow[]> {
  authorize(ctx, WORK);
  const { id } = taskIdSchema.parse(input);
  await visibleTask(db, ctx, id);
  return selectNotes(db, id, NOTES_SHOWN);
}

export interface TaskExtras {
  latestNote: { body: string; createdBy: string; createdAt: Date } | null;
  notes: number;
  reminders: TaskReminderRow[];
}

/**
 * The newest note and running reminders of tasks the reader may see, for
 * the Tasks page (unknown or hidden ids are left out).
 */
export async function describeTaskExtras(
  db: DbExecutor,
  ctx: ActorContext,
  input: { taskIds: readonly string[] },
): Promise<Map<string, TaskExtras>> {
  authorize(ctx, WORK);
  const asked = z
    .array(z.uuid())
    .max(500)
    .parse([...new Set(input.taskIds)]);
  // Visibility from the stored rows, never from what the caller says about them.
  const ids = (await selectTasksByIds(db, asked)).filter((t) => canSee(ctx, t)).map((t) => t.id);
  const [latest, reminders] = await Promise.all([
    selectLatestNotes(db, ids),
    selectRunningReminders(db, ids),
  ]);
  return new Map(
    ids.map((id) => {
      const note = latest.get(id);
      return [
        id,
        {
          latestNote: note
            ? {
                body: note.note.body,
                createdBy: note.note.createdBy,
                createdAt: note.note.createdAt,
              }
            : null,
          notes: note?.count ?? 0,
          reminders: reminders.filter((r) => r.taskId === id),
        },
      ];
    }),
  );
}

/**
 * Remind me, or (the giver or tasks.manage) the person the task is given
 * to, every N hours or days while the task is open. A new reminder for the
 * same person replaces the running one.
 */
export async function setTaskReminder(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof setTaskReminderSchema>,
  deps: Deps = {},
): Promise<{ id: string; nextAt: Date }> {
  authorize(ctx, WORK);
  const data = setTaskReminderSchema.parse(input);
  const by = actingUser(ctx, WORK);
  const at = clock(deps);
  const everyHours = data.unit === "days" ? data.every * 24 : data.every;
  return inTransaction(db, async (tx) => {
    const task = await visibleTask(tx, ctx, data.taskId, { lock: true });
    if (task.status !== "open") throw new Conflict("task_closed");
    const userId = data.who === "me" ? by : task.assigneeId;
    if (data.who === "assignee" && task.createdBy !== by && !can(ctx, MANAGE)) {
      throw new Forbidden(MANAGE);
    }
    const running = (await selectRunningReminders(tx, [task.id], { lock: true })).filter(
      (r) => r.userId === userId,
    );
    await stopReminders(
      tx,
      running.map((r) => r.id),
      by,
      at,
    );
    const id = newId(at);
    const nextAt = nextReminderAt(at, everyHours, CHISINAU_WINDOW);
    await insertReminder(tx, {
      id,
      taskId: task.id,
      userId,
      everyHours,
      nextAt,
      createdBy: by,
      createdAt: at,
    });
    await recordAudit(tx, ctx, {
      action: "tasks.reminder.set",
      entityType: "task",
      entityId: task.id,
      before: running[0] ? { everyHours: running[0].everyHours } : null,
      after: { reminderId: id, userId, everyHours },
    });
    return { id, nextAt };
  });
}

/** Stops a reminder: the person it reminds, who set it, the task's giver, or tasks.manage. */
export async function stopTaskReminder(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof stopTaskReminderSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WORK);
  const { id } = stopTaskReminderSchema.parse(input);
  const by = actingUser(ctx, WORK);
  const at = clock(deps);
  await inTransaction(db, async (tx) => {
    const reminder = await selectReminder(tx, id, { lock: true });
    if (!reminder) throw new NotFound();
    const task = await visibleTask(tx, ctx, reminder.taskId);
    const allowed =
      can(ctx, MANAGE) ||
      reminder.userId === by ||
      reminder.createdBy === by ||
      task.createdBy === by;
    if (!allowed) throw new Forbidden(MANAGE);
    if (reminder.stoppedAt) return;
    await stopReminders(tx, [id], by, at);
    await recordAudit(tx, ctx, {
      action: "tasks.reminder.stop",
      entityType: "task",
      entityId: task.id,
      before: { reminderId: id, everyHours: reminder.everyHours },
      after: null,
    });
  });
}

/**
 * Worker job `tasks.reminders` (every 15 minutes): rings the bell for each
 * reminder that is due on an open task and moves it to its next time.
 * Returns how many it sent. A run that overlaps another skips the rows the
 * other holds.
 */
export async function sendDueReminders(db: DbExecutor, deps: Deps = {}): Promise<number> {
  const at = clock(deps);
  const hour = chisinauHour(at);
  if (hour < REMIND_FROM_HOUR || hour >= REMIND_UNTIL_HOUR) return 0;
  const ctx = systemActor("worker:tasks.reminders", [WORK], { requestId: newId(at) });
  return inTransaction(db, async (tx) => {
    const due = await selectDueReminders(tx, at, REMINDERS_PER_RUN);
    let sent = 0;
    for (const r of due) {
      // Each in its own savepoint: one reminder that fails never holds back the others.
      try {
        sent += await inTransaction(tx, (sp) => ringReminder(sp, ctx, r, at));
      } catch (error) {
        deps.onError?.(r.id, error);
      }
    }
    return sent;
  });
}

/** Rings one reminder; one whose person can no longer take tasks is stopped instead. */
async function ringReminder(
  tx: DbExecutor,
  ctx: ActorContext,
  r: TaskReminderRow & { title: string; dueOn: string | null },
  at: Date,
): Promise<number> {
  const reached = await notifyUsers(tx, ctx, {
    template: "tasks.task.reminder",
    userIds: [r.userId],
    data: { taskId: r.taskId, title: r.title },
  });
  if (reached === 0) {
    await stopReminders(tx, [r.id], r.userId, at);
    await recordAudit(tx, ctx, {
      action: "tasks.reminder.stop",
      entityType: "task",
      entityId: r.taskId,
      before: { reminderId: r.id, everyHours: r.everyHours },
      after: { reason: "recipient_without_tasks" },
    });
    return 0;
  }
  await emitTaskNotice(tx, ctx, {
    taskId: r.taskId,
    userId: r.userId,
    title: r.title,
    dueOn: r.dueOn,
    kind: "reminder",
  });
  // From now, not from the missed time: a stopped worker does not ring twice.
  await markReminderSent(tx, r.id, nextReminderAt(at, r.everyHours, CHISINAU_WINDOW));
  return 1;
}
