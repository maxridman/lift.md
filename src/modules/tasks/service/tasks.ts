import { sql } from "drizzle-orm";
import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { listStaff } from "@/modules/identity";
import { notifyUsers } from "@/modules/notifications";
import { actingUser, type ActorContext, authorize, can } from "@/platform/actor";
import { type DbExecutor, inTransaction } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { Conflict, Forbidden, NotFound } from "@/platform/problem";

import {
  insertTask,
  selectSourceTasks,
  selectTask,
  selectTaskBySourceAssignee,
  selectTasksByIds,
  selectTasks,
  selectRunningReminders,
  selectUnlinkedFromMessages,
  stopReminders,
  type TaskRow,
  updateTaskRow,
} from "../db/tasks";
import { parseMinute } from "../engine/calendar";
import type { TaskPriority, TaskSource, TaskStatus } from "../engine/tasks";
import {
  createTaskSchema,
  listLinkedTasksSchema,
  listTasksSchema,
  purchaseTaskSchema,
  queryTaskSchema,
  reassignTaskSchema,
  rescheduleTaskSchema,
  rosterTaskSchema,
  setTaskStatusSchema,
  taskIdSchema,
  telegramTaskSchema,
  updateTaskSchema,
} from "../schemas";

/**
 * General tasks (ADR-076, Max 2026-12-14): one person gives another a task,
 * from the CRM or by @mentioning them in a Telegram group. Every staff role
 * holds tasks.work: a person sees the tasks given to them and by them, and
 * closes their own; tasks.manage (Global Admin) sees and changes anyone's.
 * Every change writes an audit row in the same transaction.
 */
export type Task = TaskRow;

export interface Deps {
  now?: () => Date;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

const WORK = "tasks.work" as const;
const MANAGE = "tasks.manage" as const;
const LINKED_SHOWN = 50;

/** Stops the running reminders on tasks that close, in the caller's transaction; returns them by task for the audit. */
async function stopRemindersOf(
  tx: DbExecutor,
  taskIds: readonly string[],
  by: string,
  at: Date,
): Promise<Map<string, string[]>> {
  const running = await selectRunningReminders(tx, taskIds, { lock: true });
  await stopReminders(
    tx,
    running.map((r) => r.id),
    by,
    at,
  );
  const byTask = new Map<string, string[]>();
  for (const r of running) byTask.set(r.taskId, [...(byTask.get(r.taskId) ?? []), r.id]);
  return byTask;
}

/** Whether the reader may see a task (for screens; services check again). */
export function canSee(ctx: ActorContext, t: Pick<TaskRow, "assigneeId" | "createdBy">): boolean {
  if (can(ctx, MANAGE)) return true;
  const me = ctx.kind === "user" ? ctx.userId : ctx.onBehalfOf;
  return Boolean(me) && (t.assigneeId === me || t.createdBy === me);
}

/** Done or open again: the person it was given to, who gave it, or tasks.manage. Cancel: the giver or tasks.manage. */
export function canSetStatus(
  ctx: ActorContext,
  t: Pick<TaskRow, "assigneeId" | "createdBy">,
  status: TaskStatus,
): boolean {
  if (!can(ctx, WORK)) return false;
  if (can(ctx, MANAGE)) return true;
  const me = ctx.kind === "user" ? ctx.userId : ctx.onBehalfOf;
  if (!me) return false;
  if (status === "cancelled") return t.createdBy === me;
  return t.assigneeId === me || t.createdBy === me;
}

/** A task goes only to active staff who can work on tasks. */
async function assertAssignee(
  db: DbExecutor,
  ctx: ActorContext,
  assigneeId: string,
): Promise<void> {
  const staff = await listStaff(db, ctx, { permission: WORK });
  if (!staff.some((s) => s.id === assigneeId)) {
    throw new Conflict("task_assignee_no_access", [
      { path: "assigneeId", code: "task_assignee_no_access" },
    ]);
  }
}

/** A task is about one lift or one project, never both (the target schemas, ADR-076). */
function assertOneTarget(data: { elevatorId?: string | null; projectId?: string | null }): void {
  if (data.elevatorId && data.projectId) {
    // No field paths: the forms hold both ids in one "Elevator or Project" field, so a toast.
    throw new Conflict("task_one_target");
  }
}

interface NewTask {
  title: string;
  description: string | null;
  assigneeId: string;
  dueOn: string | null;
  elevatorId: string | null;
  projectId: string | null;
  source: TaskSource;
  sourceRef: string | null;
  priority?: TaskPriority;
  /** Due time, minutes after midnight Chisinau, and the assignee's reminders before it (ADR-099). */
  dueMinute?: number | null;
  remindBefore?: number[];
}

/** Inserts with audit and the assignee's bell; false when the message already gave them this task. */
async function insertNew(
  db: DbExecutor,
  ctx: ActorContext,
  by: string,
  data: NewTask,
  at: Date,
): Promise<{ id: string; created: boolean }> {
  const id = newId(at);
  const created = await insertTask(db, {
    id,
    ...data,
    createdBy: by,
    createdAt: at,
    updatedBy: by,
    updatedAt: at,
  });
  if (!created) return { id, created };
  await recordAudit(db, ctx, {
    action: "tasks.task.create",
    entityType: "task",
    entityId: id,
    before: null,
    after: {
      title: data.title,
      assigneeId: data.assigneeId,
      source: data.source,
      priority: data.priority ?? "standard",
      elevatorId: data.elevatorId,
      projectId: data.projectId,
    },
  });
  if (data.assigneeId !== by) {
    await notifyUsers(db, ctx, {
      template: "tasks.task.assigned",
      userIds: [data.assigneeId],
      data: { taskId: id, title: data.title },
    });
    // The assignee also hears it in Telegram, if linked (CRM revision 2 T3). A task made
    // from a Telegram @mention was already answered there.
    if (data.source !== "telegram") {
      await emitTaskNotice(db, ctx, {
        taskId: id,
        userId: data.assigneeId,
        title: data.title,
        dueOn: data.dueOn,
        kind: "assigned",
        fromUserId: by,
      });
    }
  }
  return { id, created };
}

/**
 * The CRM's New Task form, optionally about one lift or project (Max
 * 2026-12-19). The caller checks the reader may see that lift or project
 * (the tasks page does, with the register and projects services).
 */
export async function createTask(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof createTaskSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, WORK);
  const data = createTaskSchema.parse(input);
  const by = actingUser(ctx, WORK);
  assertOneTarget(data);
  await assertAssignee(db, ctx, data.assigneeId);
  const at = clock(deps);
  const { id } = await inTransaction(db, (tx) =>
    insertNew(
      tx,
      ctx,
      by,
      {
        title: data.title,
        description: data.description,
        assigneeId: data.assigneeId,
        dueOn: data.dueOn ?? null,
        elevatorId: data.elevatorId ?? null,
        projectId: data.projectId ?? null,
        source: "crm",
        sourceRef: null,
        priority: data.priority,
        dueMinute: data.dueTime === null ? null : parseMinute(data.dueTime),
        remindBefore: data.remindBefore,
      },
      at,
    ),
  );
  return { id };
}

/**
 * Make Task on a Telegram query card (CRM revision 2 T3, ADR-090), in the
 * caller's transaction: a task for the reviewer or someone else, linked to
 * the report's lift or project (source `query`; the card keeps the link).
 */
export async function createQueryTask(
  tx: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof queryTaskSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, WORK);
  const data = queryTaskSchema.parse(input);
  const by = actingUser(ctx, WORK);
  assertOneTarget(data);
  await assertAssignee(tx, ctx, data.assigneeId);
  const { id } = await insertNew(
    tx,
    ctx,
    by,
    {
      title: data.title,
      description: data.description,
      assigneeId: data.assigneeId,
      dueOn: data.dueOn ?? null,
      elevatorId: data.elevatorId ?? null,
      projectId: data.projectId ?? null,
      source: "query",
      sourceRef: null,
      priority: data.priority,
    },
    clock(deps),
  );
  return { id };
}

/** These tasks, those the reader may see (a query card's tasks, ADR-090). */
export async function listTasksByIds(
  db: DbExecutor,
  ctx: ActorContext,
  ids: readonly string[],
): Promise<Task[]> {
  authorize(ctx, WORK);
  const rows = await selectTasksByIds(db, ids.slice(0, LINKED_SHOWN * 4));
  return rows.filter((r) => canSee(ctx, r));
}

/**
 * A task from an @mention in a Telegram group, in the caller's transaction,
 * as the sender (actor on behalf of them). The same message gives a person
 * one task however often it is processed (`created` false the second time).
 */
export async function createTelegramTask(
  tx: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof telegramTaskSchema>,
  deps: Deps = {},
): Promise<{ id: string; created: boolean }> {
  authorize(ctx, WORK);
  const data = telegramTaskSchema.parse(input);
  const by = actingUser(ctx, WORK);
  await assertAssignee(tx, ctx, data.assigneeId);
  return insertNew(
    tx,
    ctx,
    by,
    {
      title: data.title,
      description: data.description,
      assigneeId: data.assigneeId,
      dueOn: null,
      elevatorId: data.elevatorId ?? null,
      projectId: data.projectId ?? null,
      source: "telegram",
      sourceRef: data.messageId,
    },
    clock(deps),
  );
}

/**
 * The task a roster entry gives its person (ADR-081), in the caller's
 * transaction, as the manager who assigned it. One task per entry and person
 * (task_source_assignee_uq): `created` is false the second time.
 */
export async function createRosterTask(
  tx: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof rosterTaskSchema>,
  deps: Deps = {},
): Promise<{ id: string; created: boolean }> {
  authorize(ctx, WORK);
  const data = rosterTaskSchema.parse(input);
  const by = actingUser(ctx, WORK);
  await assertAssignee(tx, ctx, data.assigneeId);
  return insertNew(
    tx,
    ctx,
    by,
    {
      title: data.title,
      description: data.description,
      assigneeId: data.assigneeId,
      dueOn: data.dueOn,
      elevatorId: data.elevatorId ?? null,
      projectId: data.projectId ?? null,
      source: "roster",
      sourceRef: data.entryId,
    },
    clock(deps),
  );
}

/**
 * Closes the open tasks these roster entries gave: done once the visit is
 * recorded, cancelled when the entry is cancelled (ADR-081). In the caller's
 * transaction; the roster module checked its own right first. Returns how
 * many it closed.
 */
export async function closeRosterTasks(
  tx: DbExecutor,
  ctx: ActorContext,
  input: { entryIds: readonly string[]; status: "done" | "cancelled" },
  deps: Deps = {},
): Promise<number> {
  authorize(ctx, WORK);
  return closeSourceTasks(tx, ctx, "roster", input.entryIds, input.status, null, deps);
}

/** Closes the open tasks of these source refs (all, or all but `keep`'s), with audit; returns how many. */
async function closeSourceTasks(
  tx: DbExecutor,
  ctx: ActorContext,
  source: "roster" | "purchase",
  refs: readonly string[],
  status: "done" | "cancelled",
  keep: string | null,
  deps: Deps,
): Promise<number> {
  const by = actingUser(ctx, WORK);
  const at = clock(deps);
  const open = (await selectSourceTasks(tx, source, refs)).filter(
    (t) => t.status === "open" && t.assigneeId !== keep,
  );
  const stopped = await stopRemindersOf(
    tx,
    open.map((t) => t.id),
    by,
    at,
  );
  for (const row of open) {
    await updateTaskRow(tx, row.id, { status, doneAt: at, doneBy: by }, by, at);
    await recordAudit(tx, ctx, {
      action: "tasks.task.status",
      entityType: "task",
      entityId: row.id,
      before: { status: row.status },
      after: {
        status,
        source,
        ...(stopped.has(row.id) ? { remindersStopped: stopped.get(row.id) } : {}),
      },
    });
  }
  return open.length;
}

/**
 * The buyer's task for a purchase request (CRM revision 2 PR G, ADR-084), in
 * the caller's transaction, as whoever named the buyer. One task per request
 * and buyer: naming another buyer cancels the previous buyer's open task, and
 * naming an earlier buyer again reopens theirs.
 */
export async function assignPurchaseTask(
  tx: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof purchaseTaskSchema>,
  deps: Deps = {},
): Promise<{ id: string; created: boolean }> {
  authorize(ctx, WORK);
  const data = purchaseTaskSchema.parse(input);
  const by = actingUser(ctx, WORK);
  await assertAssignee(tx, ctx, data.assigneeId);
  await closeSourceTasks(tx, ctx, "purchase", [data.requestId], "cancelled", data.assigneeId, deps);
  const earlier = (await selectSourceTasks(tx, "purchase", [data.requestId])).find(
    (t) => t.assigneeId === data.assigneeId,
  );
  const at = clock(deps);
  if (earlier) {
    if (earlier.status !== "open") {
      await updateTaskRow(tx, earlier.id, { status: "open", doneAt: null, doneBy: null }, by, at);
      await recordAudit(tx, ctx, {
        action: "tasks.task.status",
        entityType: "task",
        entityId: earlier.id,
        before: { status: earlier.status },
        after: { status: "open", source: "purchase" },
      });
    }
    return { id: earlier.id, created: false };
  }
  return insertNew(
    tx,
    ctx,
    by,
    {
      title: data.title,
      description: null,
      assigneeId: data.assigneeId,
      dueOn: data.dueOn ?? null,
      elevatorId: data.elevatorId ?? null,
      projectId: data.projectId ?? null,
      source: "purchase",
      sourceRef: data.requestId,
    },
    at,
  );
}

/**
 * Closes the buyer's open task of these purchase requests: done once the
 * goods arrive, cancelled with the request or when nobody buys any more.
 * In the caller's transaction; procurement checked its own right first.
 */
export async function closePurchaseTasks(
  tx: DbExecutor,
  ctx: ActorContext,
  input: { requestIds: readonly string[]; status: "done" | "cancelled" },
  deps: Deps = {},
): Promise<number> {
  authorize(ctx, WORK);
  return closeSourceTasks(tx, ctx, "purchase", input.requestIds, input.status, null, deps);
}

/**
 * Names the lift (or project) on tasks from Telegram messages that had none
 * yet, once the report has one (the bot found its lift after the mention).
 */
export async function linkTelegramTasks(
  tx: DbExecutor,
  ctx: ActorContext,
  input: { messageIds: readonly string[]; elevatorId?: string; projectId?: string },
  deps: Deps = {},
): Promise<number> {
  authorize(ctx, WORK);
  if (!input.elevatorId === !input.projectId) throw new Conflict("one_target");
  const rows = await selectUnlinkedFromMessages(tx, input.messageIds);
  if (rows.length === 0) return 0;
  const by = actingUser(ctx, WORK);
  const at = clock(deps);
  for (const row of rows) {
    const set = input.elevatorId
      ? { elevatorId: input.elevatorId }
      : { projectId: input.projectId! };
    await updateTaskRow(tx, row.id, set, by, at);
    await recordAudit(tx, ctx, {
      action: "tasks.task.link",
      entityType: "task",
      entityId: row.id,
      before: { elevatorId: null, projectId: null },
      after: set,
    });
  }
  return rows.length;
}

/** Done, open again or cancelled; the giver hears when it is done. Returns the task as it is now. */
export async function setTaskStatus(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof setTaskStatusSchema>,
  deps: Deps = {},
): Promise<{ task: Task; changed: boolean }> {
  authorize(ctx, WORK);
  const data = setTaskStatusSchema.parse(input);
  const by = actingUser(ctx, WORK);
  const at = clock(deps);
  return inTransaction(db, async (tx) => {
    const old = await selectTask(tx, data.id, { lock: true });
    if (!old || !canSee(ctx, old)) throw new NotFound();
    if (!canSetStatus(ctx, old, data.status)) throw new Forbidden(WORK);
    if (data.version !== undefined && data.version !== old.version) {
      throw new Conflict("stale_task");
    }
    if (old.status === data.status) return { task: old, changed: false };
    // A cancelled task comes back only through its giver (or tasks.manage), not the assignee.
    if (old.status === "cancelled" && !canSetStatus(ctx, old, "cancelled")) {
      throw new Conflict("task_closed");
    }
    const closed =
      data.status === "open" ? { doneAt: null, doneBy: null } : { doneAt: at, doneBy: by };
    await updateTaskRow(tx, old.id, { status: data.status, ...closed }, by, at);
    // A closed task reminds nobody (ADR-083).
    const stopped =
      data.status === "open"
        ? new Map<string, string[]>()
        : await stopRemindersOf(tx, [old.id], by, at);
    await recordAudit(tx, ctx, {
      action: "tasks.task.status",
      entityType: "task",
      entityId: old.id,
      before: { status: old.status },
      after: {
        status: data.status,
        ...(stopped.has(old.id) ? { remindersStopped: stopped.get(old.id) } : {}),
      },
    });
    if (data.status === "done" && old.createdBy !== by) {
      await notifyUsers(tx, ctx, {
        template: "tasks.task.done",
        userIds: [old.createdBy],
        data: { taskId: old.id, title: old.title },
      });
    }
    const task = (await selectTask(tx, old.id))!;
    return { task, changed: true };
  });
}

/** Who acts on a task from Telegram: its assignee (start), or also its giver or tasks.manage (reassign). */
function mayHandle(ctx: ActorContext, t: TaskRow, who: "assignee" | "either"): boolean {
  const me = ctx.kind === "user" ? ctx.userId : ctx.onBehalfOf;
  // Only the assignee takes a task on; moving it is also for its giver and tasks.manage.
  if (who === "either" && can(ctx, MANAGE)) return true;
  if (!me) return false;
  return t.assigneeId === me || (who === "either" && t.createdBy === me);
}

/** Roster and purchase tasks follow their roster entry or request; they are not moved by hand. */
const NOT_REASSIGNABLE = new Set(["roster", "purchase"]);

/**
 * "🛠 Взять в работу" (bot v2, ADR-093, Max 2026-12-17): the assignee marks an
 * open task in progress. It stays open (done, reminders and lists as before);
 * a second press changes nothing.
 */
export async function startTask(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof taskIdSchema>,
  deps: Deps = {},
): Promise<{ task: Task; changed: boolean }> {
  authorize(ctx, WORK);
  const { id } = taskIdSchema.parse(input);
  const by = actingUser(ctx, WORK);
  const at = clock(deps);
  return inTransaction(db, async (tx) => {
    const old = await selectTask(tx, id, { lock: true });
    if (!old || !canSee(ctx, old)) throw new NotFound();
    if (!mayHandle(ctx, old, "assignee")) throw new Forbidden(WORK);
    if (old.status !== "open") throw new Conflict("task_closed");
    if (old.startedAt) return { task: old, changed: false };
    await updateTaskRow(tx, old.id, { startedAt: at, startedBy: by }, by, at);
    await recordAudit(tx, ctx, {
      action: "tasks.task.start",
      entityType: "task",
      entityId: old.id,
      before: { startedAt: null },
      after: { startedAt: at.toISOString() },
    });
    return { task: (await selectTask(tx, old.id))!, changed: true };
  });
}

/**
 * "👤 Переназначить" (bot v2, ADR-093): the assignee, the giver or tasks.manage
 * gives an open task to another person who can work on tasks. It is no longer
 * in progress; the new assignee gets the bell and the Telegram message, the
 * previous one (if not the one who moved it) a bell.
 */
export async function reassignTask(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof reassignTaskSchema>,
  deps: Deps = {},
): Promise<{ task: Task; changed: boolean }> {
  authorize(ctx, WORK);
  const data = reassignTaskSchema.parse(input);
  const by = actingUser(ctx, WORK);
  const at = clock(deps);
  return inTransaction(db, async (tx) => {
    const old = await selectTask(tx, data.id, { lock: true });
    if (!old || !canSee(ctx, old)) throw new NotFound();
    if (!mayHandle(ctx, old, "either")) throw new Forbidden(WORK);
    if (old.status !== "open") throw new Conflict("task_closed");
    if (NOT_REASSIGNABLE.has(old.source)) throw new Conflict("task_not_reassignable");
    if (old.assigneeId === data.assigneeId) return { task: old, changed: false };
    await assertAssignee(tx, ctx, data.assigneeId);
    // One task per person per Telegram message: they already have this one. The lock keeps
    // two moves of sibling tasks to one person from both passing the check.
    if (old.sourceRef) {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`tasks:${old.sourceRef}:${data.assigneeId}`}, 0))`,
      );
      if (await selectTaskBySourceAssignee(tx, old.sourceRef, data.assigneeId)) {
        throw new Conflict("task_already_assigned");
      }
    }
    await updateTaskRow(
      tx,
      old.id,
      { assigneeId: data.assigneeId, startedAt: null, startedBy: null },
      by,
      at,
    );
    await recordAudit(tx, ctx, {
      action: "tasks.task.reassign",
      entityType: "task",
      entityId: old.id,
      before: { assigneeId: old.assigneeId },
      after: { assigneeId: data.assigneeId },
    });
    if (data.assigneeId !== by) {
      await notifyUsers(tx, ctx, {
        template: "tasks.task.assigned",
        userIds: [data.assigneeId],
        data: { taskId: old.id, title: old.title },
      });
      await emitTaskNotice(tx, ctx, {
        taskId: old.id,
        userId: data.assigneeId,
        title: old.title,
        dueOn: old.dueOn,
        kind: "assigned",
        fromUserId: by,
      });
    }
    if (old.assigneeId !== by) {
      await notifyUsers(tx, ctx, {
        template: "tasks.task.reassigned",
        userIds: [old.assigneeId],
        data: { taskId: old.id, title: old.title },
      });
    }
    return { task: (await selectTask(tx, old.id))!, changed: true };
  });
}

/**
 * Title, description, due date, priority and the lift or project it is about:
 * the giver or tasks.manage, while the task is open. Leaving both link ids out
 * keeps the link.
 */
export async function updateTask(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof updateTaskSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WORK);
  const data = updateTaskSchema.parse(input);
  const by = actingUser(ctx, WORK);
  assertOneTarget(data);
  const at = clock(deps);
  const relink = data.elevatorId !== undefined || data.projectId !== undefined;
  await inTransaction(db, async (tx) => {
    const old = await selectTask(tx, data.id, { lock: true });
    if (!old || !canSee(ctx, old)) throw new NotFound();
    if (!can(ctx, MANAGE) && old.createdBy !== by) throw new Forbidden(MANAGE);
    if (old.status !== "open") throw new Conflict("task_closed");
    if (old.version !== data.version) throw new Conflict("stale_task");
    const after = {
      title: data.title,
      description: data.description,
      dueOn: data.dueOn ?? null,
      dueMinute: data.dueTime === null ? null : parseMinute(data.dueTime),
      remindBefore: data.remindBefore,
      priority: data.priority,
      elevatorId: relink ? (data.elevatorId ?? null) : old.elevatorId,
      projectId: relink ? (data.projectId ?? null) : old.projectId,
    };
    const before = {
      title: old.title,
      description: old.description,
      dueOn: old.dueOn,
      dueMinute: old.dueMinute,
      remindBefore: old.remindBefore,
      priority: old.priority as TaskPriority,
      elevatorId: old.elevatorId,
      projectId: old.projectId,
    };
    if (JSON.stringify(after) === JSON.stringify(before)) return;
    await updateTaskRow(tx, old.id, after, by, at);
    await recordAudit(tx, ctx, {
      action: "tasks.task.update",
      entityType: "task",
      entityId: old.id,
      before,
      after,
    });
  });
}

/**
 * Dragging a task to another day or time on the calendar (ADR-099): the
 * same people who may edit it (its giver, tasks.manage), with the version
 * they saw. Dropped on a day without a time, it keeps no time and its
 * before-reminders go (they need a time).
 */
export async function rescheduleTask(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof rescheduleTaskSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WORK);
  const data = rescheduleTaskSchema.parse(input);
  const by = actingUser(ctx, WORK);
  const at = clock(deps);
  await inTransaction(db, async (tx) => {
    const old = await selectTask(tx, data.id, { lock: true });
    if (!old || !canSee(ctx, old)) throw new NotFound();
    if (!can(ctx, MANAGE) && old.createdBy !== by) throw new Forbidden(MANAGE);
    if (old.status !== "open") throw new Conflict("task_closed");
    if (old.version !== data.version) throw new Conflict("stale_task");
    const dueMinute = data.dueTime === null ? null : parseMinute(data.dueTime);
    const after = {
      dueOn: data.dueOn,
      dueMinute,
      remindBefore: dueMinute === null ? [] : old.remindBefore,
    };
    const before = { dueOn: old.dueOn, dueMinute: old.dueMinute, remindBefore: old.remindBefore };
    if (JSON.stringify(after) === JSON.stringify(before)) return;
    await updateTaskRow(tx, old.id, after, by, at);
    await recordAudit(tx, ctx, {
      action: "tasks.task.update",
      entityType: "task",
      entityId: old.id,
      before,
      after,
    });
  });
}

export async function getTask(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof taskIdSchema>,
): Promise<Task> {
  authorize(ctx, WORK);
  const { id } = taskIdSchema.parse(input);
  const row = await selectTask(db, id);
  if (!row || !canSee(ctx, row)) throw new NotFound();
  return row;
}

/** My Tasks: given to me, given by me, or (tasks.manage) everyone's. */
export async function listTasks(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof listTasksSchema> = {},
): Promise<Task[]> {
  authorize(ctx, WORK);
  const data = listTasksSchema.parse(input);
  if (data.side === "all") authorize(ctx, MANAGE);
  const me = actingUser(ctx, WORK);
  return selectTasks(db, {
    person: data.side === "all" ? null : { userId: me, side: data.side },
    status: data.status,
    limit: data.limit,
  });
}

/**
 * Open tasks on one lift or project, for its page: the reader's own (given
 * or received), or everyone's with tasks.manage.
 */
export async function listLinkedTasks(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof listLinkedTasksSchema>,
): Promise<Task[]> {
  authorize(ctx, WORK);
  const data = listLinkedTasksSchema.parse(input);
  // Only tasks the reader may see: their own (given or received), or all with tasks.manage.
  const me = actingUser(ctx, WORK);
  return selectTasks(db, {
    person: can(ctx, MANAGE) ? null : { userId: me, side: "both" },
    status: "open",
    ...(data.elevatorId ? { elevatorId: data.elevatorId } : { projectId: data.projectId! }),
    limit: LINKED_SHOWN,
  });
}

/**
 * A task given to someone, or one of its reminders ringing (CRM revision 2 T3,
 * ADR-089): `tasks.task.notice.v1` lets the Telegram bot tell the person in
 * their private chat, with a Done button. Payload {taskId, userId, title, dueOn, kind,
 * fromUserId?} (fromUserId: who gave it, since 2026-12-19).
 */
export const TASK_NOTICE = "tasks.task.notice.v1";

export async function emitTaskNotice(
  db: DbExecutor,
  ctx: ActorContext,
  payload: {
    taskId: string;
    userId: string;
    title: string;
    dueOn: string | null;
    kind: "assigned" | "reminder";
    /** Who gave the task (named in the message, Max 2026-12-19); none for reminders. */
    fromUserId?: string;
  },
): Promise<void> {
  await emit(db, ctx, {
    type: TASK_NOTICE,
    aggregateType: "task",
    aggregateId: payload.taskId,
    payload,
  });
}
