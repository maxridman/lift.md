import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import {
  assertAttachable,
  describeFiles,
  type FileSummary,
  type UploadPolicy,
} from "@/modules/documents";
import { listStaff } from "@/modules/identity";
import { notifyUsers } from "@/modules/notifications";
import {
  actingUser,
  type ActorContext,
  authorize,
  can,
  type PermissionCode,
} from "@/platform/actor";
import { type Db, type DbExecutor, postgresError, type Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { Conflict, Forbidden, NotFound } from "@/platform/problem";

import { type ProjectRow, selectProject } from "../db/projects";
import {
  closeGap,
  countColumn,
  hideComment,
  insertComment,
  insertProjectFiles,
  insertTask,
  openGap,
  selectBoard,
  selectComment,
  selectComments,
  selectMyTasks,
  selectProjectFiles,
  selectTask,
  selectTaskFiles,
  type TaskRow,
  updateTaskRow,
} from "../db/tasks";
import type { Stage } from "../engine/stages";
import {
  assignTaskSchema,
  attachProjectFilesSchema,
  commentIdSchema,
  commentTaskSchema,
  createTaskSchema,
  listMyTasksSchema,
  moveTaskSchema,
  projectIdSchema,
  setTaskStatusSchema,
  taskIdSchema,
  updateTaskSchema,
} from "../schemas";
import { recordProjectEvent } from "./history";

/**
 * Board tasks, comments and files (M4 phase 2, ADR-058). Whoever holds
 * projects.task.write plans any task; projects.task.work lets a person work
 * on the tasks given to them or to their department (move, finish, attach).
 * Every change writes an audit row and a project history row.
 */
export type Task = TaskRow;

export interface Deps {
  now?: () => Date;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

const READ = "projects.read" as const;
const WORK = "projects.task.work" as const;
const WRITE = "projects.task.write" as const;
const MANAGE = "projects.manage" as const;

/** Files on projects and tasks: what can be uploaded, and who may (documents). */
export const PROJECT_FILES: UploadPolicy = {
  ownerModule: "projects",
  permission: WORK,
  allowedTypes: ["jpg", "png", "webp", "heic", "pdf", "mp4", "mov"],
};

/** A task given to this person, or to their department with no one named. */
function isMine(ctx: ActorContext, t: Pick<TaskRow, "assigneeId" | "departmentRole">): boolean {
  if (ctx.kind !== "user") return false;
  if (t.assigneeId) return t.assigneeId === ctx.userId;
  return t.departmentRole !== null && t.departmentRole === ctx.role;
}

/** Whether the reader may move, finish and attach files to a task (for screens; services check again). */
export function canWorkOn(
  ctx: ActorContext,
  t: Pick<TaskRow, "assigneeId" | "departmentRole">,
): boolean {
  return can(ctx, WRITE) || (can(ctx, WORK) && isMine(ctx, t));
}

function assertCanWork(ctx: ActorContext, t: TaskRow): void {
  if (can(ctx, WRITE)) return;
  authorize(ctx, WORK);
  if (!isMine(ctx, t)) throw new Forbidden(WRITE);
}

async function lockProject(tx: Tx, id: string): Promise<ProjectRow> {
  const row = await selectProject(tx, id, { lock: true });
  if (!row) throw new NotFound();
  return row;
}

/** Tasks change only on open projects (active or on hold). */
function assertOpen(p: ProjectRow): void {
  if (p.status !== "active" && p.status !== "on_hold") throw new Conflict("project_not_active");
}

/** Locks the task's project, then the task (lock order project, task). */
async function lockTask(tx: Tx, id: string): Promise<{ project: ProjectRow; task: TaskRow }> {
  const found = await selectTask(tx, id);
  if (!found) throw new NotFound();
  const project = await lockProject(tx, found.projectId);
  const row = await selectTask(tx, id, { lock: true });
  if (!row) throw new NotFound();
  return { project, task: row };
}

async function mapTaskConflicts<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const pg = postgresError(error);
    if (pg?.code === "23503" && pg.constraint === "task_department_fk") {
      throw new Conflict("unknown_role", [{ path: "departmentRole", code: "unknown_role" }]);
    }
    if (pg?.code === "23505" && pg.constraint === "project_file_pkey") {
      throw new Conflict("file_already_attached");
    }
    throw error;
  }
}

/** An assignee must be someone who can work on tasks. */
async function assertAssignee(db: Db, ctx: ActorContext, assigneeId: string | null | undefined) {
  if (!assigneeId) return;
  const staff = await listStaff(db, ctx, { permission: WORK });
  if (!staff.some((s) => s.id === assigneeId)) {
    throw new Conflict("assignee_no_access", [{ path: "assigneeId", code: "assignee_no_access" }]);
  }
}

interface Assignment {
  assigneeId: string | null;
  departmentRole: string | null;
}

/**
 * Tells the new assignee, or (with no one named) the department's people,
 * that a task is theirs. Nobody is told about their own change.
 */
async function notifyAssignment(
  tx: Tx,
  db: Db,
  ctx: ActorContext,
  p: ProjectRow,
  t: { id: string; title: string },
  a: Assignment,
): Promise<void> {
  const me = ctx.kind === "user" ? ctx.userId : ctx.onBehalfOf;
  const data = { projectId: p.id, taskId: t.id, number: p.number, title: t.title };
  if (a.assigneeId) {
    if (a.assigneeId !== me) {
      await notifyUsers(tx, ctx, {
        template: "projects.task.assigned",
        userIds: [a.assigneeId],
        data,
      });
    }
    return;
  }
  if (!a.departmentRole) return;
  // Only people who can work on the task are told it is theirs.
  const staff = await listStaff(db, ctx, { permission: WORK });
  const userIds = staff
    .filter((s) => s.roleCode === a.departmentRole && s.id !== me)
    .map((s) => s.id);
  await notifyUsers(tx, ctx, { template: "projects.task.department", userIds, data });
}

interface NewTask {
  stage: Stage;
  title: string;
  description?: string | null;
  assigneeId?: string | null;
  departmentRole?: string | null;
  dueOn?: string | null;
}

/**
 * Inserts a task at the end of its column with audit, history, the assigned
 * event and the bell, inside the caller's transaction on a locked, open project.
 */
export async function insertNewTask(
  tx: Tx,
  db: Db,
  ctx: ActorContext,
  by: string,
  p: ProjectRow,
  data: NewTask,
  at: Date,
): Promise<string> {
  const id = newId();
  const assignment = {
    assigneeId: data.assigneeId ?? null,
    departmentRole: data.departmentRole ?? null,
  };
  const position = await countColumn(tx, p.id, data.stage);
  await insertTask(tx, {
    id,
    projectId: p.id,
    stage: data.stage,
    position,
    title: data.title,
    description: data.description ?? null,
    ...assignment,
    dueOn: data.dueOn ?? null,
    createdBy: by,
    createdAt: at,
    updatedBy: by,
    updatedAt: at,
  });
  await recordAudit(tx, ctx, {
    action: "projects.task.create",
    entityType: "project_task",
    entityId: id,
    before: null,
    after: { projectId: p.id, stage: data.stage, title: data.title, ...assignment },
  });
  await recordProjectEvent(tx, ctx, {
    projectId: p.id,
    taskId: id,
    type: "task.created",
    data: { title: data.title, stage: data.stage },
    at,
  });
  if (assignment.assigneeId || assignment.departmentRole) {
    await emit(tx, ctx, {
      type: "projects.task.assigned.v1",
      aggregateType: "project_task",
      aggregateId: id,
      payload: { projectId: p.id, taskId: id, ...assignment },
    });
    await notifyAssignment(tx, db, ctx, p, { id, title: data.title }, assignment);
  }
  return id;
}

export async function createTask(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof createTaskSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, WRITE);
  const data = createTaskSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  await assertAssignee(db, ctx, data.assigneeId);
  const at = clock(deps);
  let id = "";
  await mapTaskConflicts(() =>
    db.transaction(async (tx) => {
      const p = await lockProject(tx, data.projectId);
      assertOpen(p);
      id = await insertNewTask(tx, db, ctx, by, p, data, at);
    }),
  );
  return { id };
}

export async function updateTask(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof updateTaskSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WRITE);
  const data = updateTaskSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const { project: p, task: old } = await lockTask(tx, data.id);
    assertOpen(p);
    if (old.version !== data.version) throw new Conflict("stale_task");
    const after = { title: data.title, description: data.description, dueOn: data.dueOn ?? null };
    const before = { title: old.title, description: old.description, dueOn: old.dueOn };
    const changed = (Object.keys(after) as (keyof typeof after)[]).filter(
      (k) => after[k] !== before[k],
    );
    if (changed.length === 0) return;
    await updateTaskRow(tx, old.id, after, by, at);
    await recordAudit(tx, ctx, {
      action: "projects.task.update",
      entityType: "project_task",
      entityId: old.id,
      before: Object.fromEntries(changed.map((k) => [k, before[k]])),
      after: Object.fromEntries(changed.map((k) => [k, after[k]])),
    });
    await recordProjectEvent(tx, ctx, {
      projectId: p.id,
      taskId: old.id,
      type: "task.updated",
      data: { fields: changed },
      at,
    });
  });
}

export async function assignTask(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof assignTaskSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WRITE);
  const data = assignTaskSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  await assertAssignee(db, ctx, data.assigneeId);
  const at = clock(deps);
  const after = {
    assigneeId: data.assigneeId ?? null,
    departmentRole: data.departmentRole ?? null,
  };
  await mapTaskConflicts(() =>
    db.transaction(async (tx) => {
      const { project: p, task: old } = await lockTask(tx, data.id);
      assertOpen(p);
      if (old.version !== data.version) throw new Conflict("stale_task");
      const before = { assigneeId: old.assigneeId, departmentRole: old.departmentRole };
      if (
        before.assigneeId === after.assigneeId &&
        before.departmentRole === after.departmentRole
      ) {
        return;
      }
      await updateTaskRow(tx, old.id, after, by, at);
      await recordAudit(tx, ctx, {
        action: "projects.task.assign",
        entityType: "project_task",
        entityId: old.id,
        before,
        after,
      });
      await recordProjectEvent(tx, ctx, {
        projectId: p.id,
        taskId: old.id,
        type: "task.assigned",
        data: after,
        at,
      });
      await emit(tx, ctx, {
        type: "projects.task.assigned.v1",
        aggregateType: "project_task",
        aggregateId: old.id,
        payload: { projectId: p.id, taskId: old.id, ...after },
      });
      // Only the people who are new to the task hear about it.
      const fresh = {
        assigneeId: after.assigneeId !== before.assigneeId ? after.assigneeId : null,
        // The department hears when it gets the task, or when its named person is taken off.
        departmentRole:
          !after.assigneeId &&
          (after.departmentRole !== before.departmentRole || before.assigneeId !== null)
            ? after.departmentRole
            : null,
      };
      await notifyAssignment(tx, db, ctx, p, old, fresh);
    }),
  );
}

/**
 * Moves a task to a column and place; the columns stay dense. Done and
 * cancelled tasks stay on the board and may be moved too. No version check:
 * a drag always applies to the task as it is now.
 */
export async function moveTask(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof moveTaskSchema>,
  deps: Deps = {},
): Promise<{ stage: Stage; position: number }> {
  authorize(ctx, WORK);
  const data = moveTaskSchema.parse(input);
  const by = actingUser(ctx, WORK);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    const { project: p, task: old } = await lockTask(tx, data.id);
    assertCanWork(ctx, old);
    assertOpen(p);
    const from = old.stage as Stage;
    const size = (await countColumn(tx, p.id, data.stage)) - (from === data.stage ? 1 : 0);
    const position = Math.min(data.position, size);
    if (from === data.stage && position === old.position) return { stage: from, position };
    await closeGap(tx, p.id, from, old.position);
    await openGap(tx, p.id, data.stage, position);
    await updateTaskRow(tx, old.id, { stage: data.stage, position }, by, at);
    await recordAudit(tx, ctx, {
      action: "projects.task.move",
      entityType: "project_task",
      entityId: old.id,
      before: { stage: from, position: old.position },
      after: { stage: data.stage, position },
    });
    if (from !== data.stage) {
      await recordProjectEvent(tx, ctx, {
        projectId: p.id,
        taskId: old.id,
        type: "task.moved",
        data: { from, to: data.stage },
        at,
      });
    }
    return { stage: data.stage, position };
  });
}

/** Done or reopened by whoever works on it; cancelled only by a planner. */
export async function setTaskStatus(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof setTaskStatusSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WORK);
  const data = setTaskStatusSchema.parse(input);
  const needs: PermissionCode = data.status === "cancelled" ? WRITE : WORK;
  authorize(ctx, needs);
  const by = actingUser(ctx, needs);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const { project: p, task: old } = await lockTask(tx, data.id);
    assertCanWork(ctx, old);
    assertOpen(p);
    if (old.status === data.status) throw new Conflict("status_unchanged");
    const done = data.status === "done";
    await updateTaskRow(
      tx,
      old.id,
      { status: data.status, doneBy: done ? by : null, doneAt: done ? at : null },
      by,
      at,
    );
    await recordAudit(tx, ctx, {
      action: "projects.task.status",
      entityType: "project_task",
      entityId: old.id,
      before: { status: old.status },
      after: { status: data.status },
    });
    await recordProjectEvent(tx, ctx, {
      projectId: p.id,
      taskId: old.id,
      type: "task.status_changed",
      data: { from: old.status, to: data.status },
      at,
    });
  });
}

/** Anyone who works on tasks may discuss any task of an open project. */
export async function commentTask(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof commentTaskSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, WORK);
  const data = commentTaskSchema.parse(input);
  const by = actingUser(ctx, WORK);
  const id = newId();
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const { project: p, task: t } = await lockTask(tx, data.taskId);
    assertOpen(p);
    await insertComment(tx, { id, taskId: t.id, authorId: by, body: data.body, createdAt: at });
    await recordAudit(tx, ctx, {
      action: "projects.comment.add",
      entityType: "project_task_comment",
      entityId: id,
      before: null,
      after: { taskId: t.id },
    });
    await recordProjectEvent(tx, ctx, {
      projectId: p.id,
      taskId: t.id,
      type: "comment.added",
      data: { commentId: id },
      at,
    });
  });
  return { id };
}

/**
 * Hides a comment: its author, or a planner. The text stays for the audit
 * trail. Allowed on closed projects too (hiding only removes text from view).
 */
export async function hideTaskComment(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof commentIdSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WORK);
  const data = commentIdSchema.parse(input);
  const by = actingUser(ctx, WORK);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const found = await selectComment(tx, data.id);
    if (!found) throw new NotFound();
    const { project: p } = await lockTask(tx, found.taskId);
    const c = await selectComment(tx, data.id, { lock: true });
    if (!c) throw new NotFound();
    if (c.authorId !== by && !can(ctx, WRITE)) throw new Forbidden(WRITE);
    if (c.deletedAt) throw new Conflict("already_hidden");
    await hideComment(tx, c.id, at);
    await recordAudit(tx, ctx, {
      action: "projects.comment.hide",
      entityType: "project_task_comment",
      entityId: c.id,
      before: { hidden: false },
      after: { hidden: true },
    });
    await recordProjectEvent(tx, ctx, {
      projectId: p.id,
      taskId: c.taskId,
      type: "comment.hidden",
      data: { commentId: c.id },
      at,
    });
  });
}

/**
 * Gives uploaded files to a task (whoever works on it) or to the project
 * itself (a planner). Only the caller's own uploads for projects qualify, and
 * uploading needs projects.task.work (PROJECT_FILES), so attaching does too.
 */
export async function attachProjectFiles(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof attachProjectFilesSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WORK);
  const data = attachProjectFilesSchema.parse(input);
  const by = actingUser(ctx, WORK);
  const at = clock(deps);
  const fileIds = [...new Set(data.fileIds)];
  await mapTaskConflicts(() =>
    db.transaction(async (tx) => {
      let p: ProjectRow;
      if (data.taskId) {
        // Check the task's project before locking anything.
        const found = await selectTask(tx, data.taskId);
        if (!found || found.projectId !== data.projectId) throw new NotFound();
        const locked = await lockTask(tx, data.taskId);
        assertCanWork(ctx, locked.task);
        p = locked.project;
      } else {
        if (!can(ctx, WRITE) && !can(ctx, MANAGE)) throw new Forbidden(WRITE);
        p = await lockProject(tx, data.projectId);
      }
      assertOpen(p);
      await assertAttachable(tx, ctx, { fileIds }, PROJECT_FILES);
      await insertProjectFiles(
        tx,
        fileIds.map((fileId) => ({
          fileId,
          projectId: p.id,
          taskId: data.taskId ?? null,
          createdBy: by,
          createdAt: at,
        })),
      );
      await recordAudit(tx, ctx, {
        action: "projects.file.attach",
        entityType: "project",
        entityId: p.id,
        before: null,
        after: { taskId: data.taskId ?? null, fileIds },
      });
      await recordProjectEvent(tx, ctx, {
        projectId: p.id,
        taskId: data.taskId ?? null,
        type: "files.attached",
        data: { count: fileIds.length },
        at,
      });
    }),
  );
}

/* Reads. */

export async function getBoard(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof projectIdSchema>,
): Promise<Task[]> {
  authorize(ctx, READ);
  const { id } = projectIdSchema.parse(input);
  if (!(await selectProject(db, id))) throw new NotFound();
  return selectBoard(db, id);
}

export interface TaskComment {
  id: string;
  authorId: string;
  /** Null once hidden. */
  body: string | null;
  createdAt: Date;
  hidden: boolean;
}

export interface TaskDetail {
  task: Task;
  comments: TaskComment[];
  files: FileSummary[];
  /** Whether the reader may move, finish and attach to this task. */
  canWork: boolean;
}

export async function getTask(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof taskIdSchema>,
): Promise<TaskDetail> {
  authorize(ctx, READ);
  const { id } = taskIdSchema.parse(input);
  const t = await selectTask(db, id);
  if (!t) throw new NotFound();
  const [comments, taskFiles] = await Promise.all([
    selectComments(db, id),
    selectTaskFiles(db, id),
  ]);
  const files = await describeFiles(
    db,
    ctx,
    { fileIds: taskFiles.map((f) => f.fileId) },
    { ownerModule: "projects", permission: READ },
  );
  return {
    task: t,
    comments: comments.map((c) => ({
      id: c.id,
      authorId: c.authorId,
      body: c.deletedAt ? null : c.body,
      createdAt: c.createdAt,
      hidden: c.deletedAt !== null,
    })),
    files,
    canWork: canWorkOn(ctx, t),
  };
}

export type ProjectFile = FileSummary & {
  taskId: string | null;
  /** The permit it belongs to (ADR-080). */
  permitId: string | null;
  createdAt: Date;
};

/** The project's own files and its tasks' files (verified ones only). */
export async function listProjectFiles(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof projectIdSchema>,
): Promise<ProjectFile[]> {
  authorize(ctx, READ);
  const { id } = projectIdSchema.parse(input);
  if (!(await selectProject(db, id))) throw new NotFound();
  const rows = await selectProjectFiles(db, id);
  const files = await describeFiles(
    db,
    ctx,
    { fileIds: rows.map((r) => r.fileId) },
    { ownerModule: "projects", permission: READ },
  );
  const byId = new Map(rows.map((r) => [r.fileId, r]));
  return files.flatMap((f) => {
    const row = byId.get(f.id);
    return row
      ? [{ ...f, taskId: row.taskId, permitId: row.permitId, createdAt: row.createdAt }]
      : [];
  });
}

export interface MyTask {
  task: Task;
  projectNumber: string;
  projectTitle: string;
}

/** The reader's open tasks and their department's unassigned ones. */
export async function listMyTasks(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof listMyTasksSchema> = {},
): Promise<MyTask[]> {
  authorize(ctx, WORK);
  const { limit } = listMyTasksSchema.parse(input);
  // A worker acting for a user (the Telegram bot's /mytasks) reads that user's list.
  const userId = ctx.kind === "user" ? ctx.userId : ctx.onBehalfOf;
  const role = ctx.kind === "user" ? ctx.role : ctx.onBehalfOfRole;
  if (!userId || !role) return [];
  return selectMyTasks(db, userId, role, limit);
}
