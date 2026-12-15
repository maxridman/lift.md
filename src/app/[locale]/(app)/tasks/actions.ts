"use server";

import { listStaff, runAction } from "@/modules/identity";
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
  stopTaskReminderSchema,
  taskIdSchema,
  updateTask,
  updateTaskSchema,
} from "@/modules/tasks";
import { getDb } from "@/platform/db";

/* Server actions for the Tasks page (ADR-076); each service authorizes again. */

const TASKS = { revalidate: ["/[locale]/tasks"] } as const;

export async function createTaskAction(raw: unknown) {
  return runAction(raw, createTaskSchema, (ctx, i, tx) => createTask(tx ?? getDb(), ctx, i), {
    ...TASKS,
    name: "tasks.createTask",
    idempotency: { scope: "tasks.createTask" },
  });
}

export async function updateTaskAction(raw: unknown) {
  return runAction(raw, updateTaskSchema, (ctx, i) => updateTask(getDb(), ctx, i), {
    ...TASKS,
    name: "tasks.updateTask",
  });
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
