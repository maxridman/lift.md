"use server";

import { runAction } from "@/modules/identity";
import {
  createTask,
  createTaskSchema,
  setTaskStatus,
  setTaskStatusFormSchema,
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
