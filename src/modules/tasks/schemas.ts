import { z } from "zod";

import {
  MAX_DESCRIPTION,
  MAX_NOTE,
  MAX_REMIND_HOURS,
  MAX_TITLE,
  TASK_PRIORITIES,
  TASK_STATUSES,
} from "./engine/tasks";

/** Zod schemas for the tasks module's inputs (docs/API.md, ADR-076). */

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const taskIdSchema = z.object({ id: z.uuid() });

/**
 * The lift or project a task is about (Max 2026-12-19): at most one of the
 * two; the service refuses both (`one_target`). On an edit, leaving both out
 * keeps the task's link; null clears it.
 */
const taskTarget = {
  elevatorId: z.uuid().nullish(),
  projectId: z.uuid().nullish(),
};

/** A hit of the task forms' "Elevator or Project" search (the tasks page's search action). */
export interface TaskTargetHit {
  kind: "elevator" | "project";
  id: string;
  label: string;
  /** The elevator's client; nothing for a project. */
  hint: string | null;
}

export const createTaskSchema = z.object({
  title: z.string().trim().min(1).max(MAX_TITLE),
  description: optText(MAX_DESCRIPTION),
  assigneeId: z.uuid(),
  dueOn: z.iso.date().nullish(),
  priority: z.enum(TASK_PRIORITIES).default("standard"),
  ...taskTarget,
});

export const updateTaskSchema = z.object({
  id: z.uuid(),
  version: z.number().int().min(1),
  title: z.string().trim().min(1).max(MAX_TITLE),
  description: optText(MAX_DESCRIPTION),
  dueOn: z.iso.date().nullish(),
  priority: z.enum(TASK_PRIORITIES).default("standard"),
  ...taskTarget,
});

/** Give an open task to someone else (bot v2, ADR-093): its assignee, its giver or tasks.manage. */
export const reassignTaskSchema = z.object({ id: z.uuid(), assigneeId: z.uuid() });

export const setTaskStatusSchema = z.object({
  id: z.uuid(),
  status: z.enum(TASK_STATUSES),
  /** The version the person saw; omitted by the bot's Done button (it acts on the task as it is). */
  version: z.number().int().min(1).optional(),
});

/** The Tasks page always sends the version it showed (the bot's Done button acts on the task as it is). */
export const setTaskStatusFormSchema = setTaskStatusSchema.extend({
  version: z.number().int().min(1),
});

export const listTasksSchema = z.object({
  /** mine: given to me; given: given by me to others; all: everyone's (tasks.manage). */
  side: z.enum(["mine", "given", "all"]).default("mine"),
  status: z.enum([...TASK_STATUSES, "all"]).default("open"),
  limit: z.number().int().min(1).max(500).default(200),
});

export const listLinkedTasksSchema = z
  .object({ elevatorId: z.uuid().optional(), projectId: z.uuid().optional() })
  .refine((v) => Boolean(v.elevatorId) !== Boolean(v.projectId), { message: "one_target" });

/** A task a roster entry gives (ADR-081): a visit on a lift or a place in a project's crew. */
export const rosterTaskSchema = z
  .object({
    assigneeId: z.uuid(),
    title: z.string().trim().min(1).max(MAX_TITLE),
    description: optText(MAX_DESCRIPTION),
    entryId: z.uuid(),
    dueOn: z.iso.date(),
    elevatorId: z.uuid().nullish(),
    projectId: z.uuid().nullish(),
  })
  .refine((v) => !v.elevatorId !== !v.projectId, { message: "one_target" });

/** The task a purchase request gives its buyer (CRM revision 2 PR G, ADR-084). */
export const purchaseTaskSchema = z.object({
  assigneeId: z.uuid(),
  title: z.string().trim().min(1).max(MAX_TITLE),
  requestId: z.uuid(),
  dueOn: z.iso.date().nullish(),
  elevatorId: z.uuid().nullish(),
  projectId: z.uuid().nullish(),
});

export const telegramTaskSchema = z.object({
  assigneeId: z.uuid(),
  title: z.string().trim().min(1).max(MAX_TITLE),
  description: optText(MAX_DESCRIPTION),
  messageId: z.uuid(),
  elevatorId: z.uuid().nullish(),
  projectId: z.uuid().nullish(),
});

/** Make Task on a Telegram query card (CRM revision 2 T3, ADR-090): linked to its lift or project. */
export const queryTaskSchema = createTaskSchema;

/** A note on a task (ADR-083). */
export const addTaskNoteSchema = z.object({
  taskId: z.uuid(),
  body: z.string().trim().min(1).max(MAX_NOTE),
});

/** A reminder for yourself or for the person the task is given to (ADR-083). */
export const setTaskReminderSchema = z
  .object({
    taskId: z.uuid(),
    who: z.enum(["me", "assignee"]),
    every: z.coerce.number().int().min(1).max(MAX_REMIND_HOURS),
    unit: z.enum(["hours", "days"]),
  })
  .refine((v) => (v.unit === "days" ? v.every * 24 : v.every) <= MAX_REMIND_HOURS, {
    message: "too_long",
    path: ["every"],
  });

export const stopTaskReminderSchema = z.object({ id: z.uuid() });
