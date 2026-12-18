import { sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  integer,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import {
  MAX_NOTE,
  MAX_REMIND_HOURS,
  TASK_PRIORITIES,
  TASK_SOURCES,
  TASK_STATUSES,
} from "../engine/tasks";

/**
 * Postgres schema owned by the tasks module (ADR-076, docs/DATABASE.md).
 * General tasks one person gives another, not tied to a project board (Max
 * 2026-12-14: an @mention in Telegram creates one). A task may name a lift or
 * a project by id only; no cross-schema foreign keys. The app never deletes
 * rows: a task is done or cancelled.
 */
export const tasksSchema = pgSchema("tasks");

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");
const at = (name: string) => timestamp(name, { withTimezone: true });

export const task = tasksSchema.table(
  "task",
  {
    id: uuid().primaryKey(),
    title: text().notNull(),
    description: text(),
    assigneeId: uuid("assignee_id").notNull(),
    dueOn: date("due_on", { mode: "string" }),
    status: text().notNull().default("open"),
    /** urgent, important or standard (CRM revision 2 PR F, ADR-083). */
    priority: text().notNull().default("standard"),
    elevatorId: uuid("elevator_id"),
    projectId: uuid("project_id"),
    source: text().notNull(),
    /** Where it came from: the Telegram message (telegram.message id), or the roster entry (roster.entry id). */
    sourceRef: uuid("source_ref"),
    doneBy: uuid("done_by"),
    doneAt: at("done_at"),
    /** In progress (bot v2, ADR-093): the assignee pressed "Взять в работу" on an open task. */
    startedBy: uuid("started_by"),
    startedAt: at("started_at"),
    version: integer().notNull().default(1),
    createdBy: uuid("created_by").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("task_status_ck", sql.raw(`status IN (${list(TASK_STATUSES)})`)),
    check("task_priority_ck", sql.raw(`priority IN (${list(TASK_PRIORITIES)})`)),
    check("task_source_ck", sql.raw(`source IN (${list(TASK_SOURCES)})`)),
    check("task_title_ck", sql`length(${t.title}) BETWEEN 1 AND 200`),
    check("task_description_ck", sql`${t.description} IS NULL OR length(${t.description}) <= 5000`),
    check(
      "task_done_ck",
      sql`(${t.status} = 'open') = (${t.doneAt} IS NULL) AND (${t.doneAt} IS NULL) = (${t.doneBy} IS NULL)`,
    ),
    check(
      "task_source_ref_ck",
      sql`(${t.source} IN ('telegram','roster','purchase')) = (${t.sourceRef} IS NOT NULL)`,
    ),
    check("task_version_ck", sql`${t.version} >= 1`),
    check("task_started_ck", sql`(${t.startedAt} IS NULL) = (${t.startedBy} IS NULL)`),
    index("task_assignee_idx").on(t.assigneeId, t.status, t.createdAt),
    index("task_created_by_idx").on(t.createdBy, t.status, t.createdAt),
    index("task_elevator_idx")
      .on(t.elevatorId, t.status)
      .where(sql`${t.elevatorId} IS NOT NULL`),
    index("task_project_idx")
      .on(t.projectId, t.status)
      .where(sql`${t.projectId} IS NOT NULL`),
    // One task per person per Telegram message, however often the message is processed.
    uniqueIndex("task_source_assignee_uq")
      .on(t.sourceRef, t.assigneeId)
      .where(sql`${t.sourceRef} IS NOT NULL`),
  ],
);

/** A running log of notes on a task (ADR-083); the newest shows on the task's row. Never edited or removed. */
export const taskNote = tasksSchema.table(
  "task_note",
  {
    id: uuid().primaryKey(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => task.id),
    body: text().notNull(),
    createdBy: uuid("created_by").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("task_note_body_ck", sql`length(${t.body}) BETWEEN 1 AND ${sql.raw(String(MAX_NOTE))}`),
    index("task_note_task_idx").on(t.taskId, t.createdAt),
  ],
);

/**
 * A reminder on a task for one person (ADR-083): a bell every `every_hours`
 * between 08:00 and 20:00 Chisinau until the task closes or someone stops it.
 * One running reminder per task and person.
 */
export const taskReminder = tasksSchema.table(
  "task_reminder",
  {
    id: uuid().primaryKey(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => task.id),
    userId: uuid("user_id").notNull(),
    everyHours: integer("every_hours").notNull(),
    nextAt: at("next_at").notNull(),
    sentCount: integer("sent_count").notNull().default(0),
    stoppedAt: at("stopped_at"),
    stoppedBy: uuid("stopped_by"),
    createdBy: uuid("created_by").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [
    check(
      "task_reminder_every_ck",
      sql`${t.everyHours} BETWEEN 1 AND ${sql.raw(String(MAX_REMIND_HOURS))}`,
    ),
    check("task_reminder_sent_ck", sql`${t.sentCount} >= 0`),
    check("task_reminder_stopped_ck", sql`(${t.stoppedAt} IS NULL) = (${t.stoppedBy} IS NULL)`),
    uniqueIndex("task_reminder_running_uq")
      .on(t.taskId, t.userId)
      .where(sql`${t.stoppedAt} IS NULL`),
    index("task_reminder_due_idx")
      .on(t.nextAt)
      .where(sql`${t.stoppedAt} IS NULL`),
  ],
);
