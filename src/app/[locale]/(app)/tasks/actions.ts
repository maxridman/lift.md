"use server";

import { z } from "zod";

import { listStaff, runAction } from "@/modules/identity";
import { getProject, listProjects } from "@/modules/projects";
import { describeElevators, matchElevators } from "@/modules/register";
import {
  addTaskNote,
  addTaskNoteSchema,
  createTask,
  createTaskSchema,
  listTaskNotes,
  setTaskReminder,
  setTaskReminderSchema,
  setTaskStatus,
  setTaskStatusFormSchema,
  stopTaskReminder,
  getTask,
  stopTaskReminderSchema,
  taskIdSchema,
  type TaskTargetHit,
  updateTask,
  updateTaskSchema,
} from "@/modules/tasks";
import { type ActorContext, authorize, can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { takeSearch } from "@/platform/http/rate-limit";
import { Forbidden, NotFound, RateLimited } from "@/platform/problem";

/* Server actions for the Tasks page (ADR-076); each service authorizes again. */

const TASKS = { revalidate: ["/[locale]/tasks"] } as const;

/**
 * The lift or project a task form links must be one the giver may read
 * (register.read or projects.read; their services authorize and 404 the rest).
 */
async function assertTarget(
  ctx: ActorContext,
  i: { elevatorId?: string | null; projectId?: string | null },
): Promise<void> {
  authorize(ctx, "tasks.work");
  const db = getDb();
  if (i.elevatorId) {
    const found = await describeElevators(db, ctx, { ids: [i.elevatorId] });
    if (found.length === 0) throw new NotFound();
  }
  if (i.projectId) await getProject(db, ctx, { id: i.projectId });
}

export async function createTaskAction(raw: unknown) {
  return runAction(
    raw,
    createTaskSchema,
    async (ctx, i, tx) => {
      await assertTarget(ctx, i);
      return createTask(tx ?? getDb(), ctx, i);
    },
    {
      ...TASKS,
      name: "tasks.createTask",
      idempotency: { scope: "tasks.createTask" },
    },
  );
}

/**
 * An edit that changes the link: the task must be visible (getTask, 404),
 * the current link readable (a link the reader can't see is not theirs to
 * drop), and only a new target is checked, so an archived one never blocks
 * a title edit.
 */
async function assertRelink(
  ctx: ActorContext,
  i: { id: string; elevatorId?: string | null; projectId?: string | null },
): Promise<void> {
  if (i.elevatorId === undefined && i.projectId === undefined) return;
  const old = await getTask(getDb(), ctx, { id: i.id });
  const elevatorId = i.elevatorId ?? null;
  const projectId = i.projectId ?? null;
  if (old.elevatorId === elevatorId && old.projectId === projectId) return;
  if (old.elevatorId && !can(ctx, "register.read")) throw new Forbidden("register.read");
  if (old.projectId && !can(ctx, "projects.read")) throw new Forbidden("projects.read");
  await assertTarget(ctx, {
    elevatorId: elevatorId !== old.elevatorId ? elevatorId : null,
    projectId: projectId !== old.projectId ? projectId : null,
  });
}

export async function updateTaskAction(raw: unknown) {
  return runAction(
    raw,
    updateTaskSchema,
    async (ctx, i) => {
      await assertRelink(ctx, i);
      await updateTask(getDb(), ctx, i);
    },
    { ...TASKS, name: "tasks.updateTask" },
  );
}

const targetSearchSchema = z.object({ q: z.string().trim().min(2).max(100) });

/**
 * The "Elevator or Project" search of the task forms (Max 2026-12-19): up to
 * eight elevators (code, address, client) and five projects (number, title),
 * each only for a reader with the right to see them.
 */
export async function searchTaskTargetsAction(raw: unknown) {
  return runAction(
    raw,
    targetSearchSchema,
    async (ctx, { q }): Promise<TaskTargetHit[]> => {
      authorize(ctx, "tasks.work");
      // A typeahead: held to the global search's own limit (30 a minute).
      const wait = takeSearch(ctx);
      if (wait > 0) throw new RateLimited(wait);
      const db = getDb();
      const [lifts, projects] = await Promise.all([
        can(ctx, "register.read") ? matchElevators(db, ctx, { q, limit: 8 }) : [],
        can(ctx, "projects.read") ? listProjects(db, ctx, { q, limit: 5 }) : [],
      ]);
      return [
        ...lifts.map((l) => ({
          kind: "elevator" as const,
          id: l.id,
          label: `${l.internalCode} · ${l.label}`,
          hint: l.clientName,
        })),
        ...projects.map((p) => ({
          kind: "project" as const,
          id: p.id,
          label: `${p.number} · ${p.title}`,
          hint: null,
        })),
      ];
    },
    { name: "tasks.searchTargets" },
  );
}

export async function setTaskStatusAction(raw: unknown) {
  return runAction(
    raw,
    setTaskStatusFormSchema,
    async (ctx, i) => {
      await setTaskStatus(getDb(), ctx, i);
    },
    { ...TASKS, name: "tasks.setTaskStatus" },
  );
}

export async function addTaskNoteAction(raw: unknown) {
  return runAction(raw, addTaskNoteSchema, (ctx, i) => addTaskNote(getDb(), ctx, i), {
    ...TASKS,
    name: "tasks.addTaskNote",
  });
}

/** The notes of one task for its drawer, with their authors' names (read only). */
export async function loadTaskNotesAction(raw: unknown) {
  return runAction(
    raw,
    taskIdSchema,
    async (ctx, i) => {
      const db = getDb();
      const [notes, staff] = await Promise.all([
        listTaskNotes(db, ctx, i),
        listStaff(db, ctx, { permission: "tasks.work" }),
      ]);
      const names = new Map(staff.map((s) => [s.id, s.name]));
      return notes.map((n) => ({
        id: n.id,
        body: n.body,
        author: names.get(n.createdBy) ?? "—",
        createdAt: n.createdAt.toISOString(),
      }));
    },
    { name: "tasks.loadTaskNotes" },
  );
}

export async function setTaskReminderAction(raw: unknown) {
  return runAction(
    raw,
    setTaskReminderSchema,
    async (ctx, i) => {
      await setTaskReminder(getDb(), ctx, i);
    },
    { ...TASKS, name: "tasks.setTaskReminder" },
  );
}

export async function stopTaskReminderAction(raw: unknown) {
  return runAction(raw, stopTaskReminderSchema, (ctx, i) => stopTaskReminder(getDb(), ctx, i), {
    ...TASKS,
    name: "tasks.stopTaskReminder",
  });
}
