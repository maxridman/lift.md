import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  date,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { PROJECT_STATUSES, STAGES } from "../engine/stages";

/**
 * Postgres schema owned by the projects module (docs/DATABASE.md section 8,
 * ADR-058). The four stages are fixed and are also the board's columns.
 * `project_event` is the project history: append only. Cross-schema FKs,
 * grants and guard triggers are in the hand-written part of migration 0033.
 */
export const projectsSchema = pgSchema("projects");

export { PROJECT_STATUSES, STAGES };
export const TASK_STATUSES = ["open", "done", "cancelled"] as const;

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");

export const project = projectsSchema.table(
  "project",
  {
    id: uuid().primaryKey(),
    number: text().notNull().unique(),
    title: text().notNull(),
    clientId: uuid("client_id").notNull(),
    buildingId: uuid("building_id").notNull(),
    managerId: uuid("manager_id"),
    currentStage: text("current_stage").notNull().default("configuration"),
    status: text().notNull().default("active"),
    plannedStart: date("planned_start", { mode: "string" }),
    plannedEnd: date("planned_end", { mode: "string" }),
    description: text(),
    statusReason: text("status_reason"),
    salesContractId: uuid("sales_contract_id"),
    version: integer().notNull().default(1),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("project_number_ck", sql`${t.number} ~ '^PRJ-[0-9]{4,}$'`),
    check("project_title_ck", sql`length(${t.title}) BETWEEN 1 AND 200`),
    check("project_stage_ck", sql.raw(`current_stage IN (${list(STAGES)})`)),
    check("project_status_ck", sql.raw(`status IN (${list(PROJECT_STATUSES)})`)),
    check(
      "project_completed_ck",
      sql`${t.status} <> 'completed' OR ${t.currentStage} = 'installation'`,
    ),
    check(
      "project_dates_ck",
      sql`${t.plannedStart} IS NULL OR ${t.plannedEnd} IS NULL OR ${t.plannedStart} <= ${t.plannedEnd}`,
    ),
    check(
      "project_description_ck",
      sql`${t.description} IS NULL OR length(${t.description}) <= 5000`,
    ),
    check("project_reason_ck", sql`${t.statusReason} IS NULL OR length(${t.statusReason}) <= 500`),
    check("project_version_ck", sql`${t.version} >= 1`),
    index("project_client_idx").on(t.clientId),
    index("project_building_idx").on(t.buildingId),
    index("project_manager_idx").on(t.managerId),
    index("project_status_idx").on(t.status, t.currentStage),
    // One project per sales contract (M6 phase 6, ADR-059).
    uniqueIndex("project_sales_contract_uq")
      .on(t.salesContractId)
      .where(sql`${t.salesContractId} IS NOT NULL`),
  ],
);

/** One row per project and stage, created with the project. */
export const projectStage = projectsSchema.table(
  "project_stage",
  {
    id: uuid().primaryKey(),
    projectId: uuid("project_id").notNull(),
    kind: text().notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    completedBy: uuid("completed_by"),
  },
  (t) => [
    unique("project_stage_kind_uq").on(t.projectId, t.kind),
    check("project_stage_kind_ck", sql.raw(`kind IN (${list(STAGES)})`)),
    check(
      "project_stage_completed_ck",
      sql`(${t.completedAt} IS NULL) = (${t.completedBy} IS NULL)
        AND (${t.completedAt} IS NULL OR ${t.startedAt} IS NOT NULL)`,
    ),
  ],
);

/** A task on the project board: its column is its stage; positions are dense per column. */
export const task = projectsSchema.table(
  "task",
  {
    id: uuid().primaryKey(),
    projectId: uuid("project_id").notNull(),
    stage: text().notNull(),
    position: integer().notNull(),
    title: text().notNull(),
    description: text(),
    assigneeId: uuid("assignee_id"),
    departmentRole: text("department_role"),
    dueOn: date("due_on", { mode: "string" }),
    status: text().notNull().default("open"),
    doneBy: uuid("done_by"),
    doneAt: timestamp("done_at", { withTimezone: true }),
    version: integer().notNull().default(1),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("task_stage_ck", sql.raw(`stage IN (${list(STAGES)})`)),
    check("task_status_ck", sql.raw(`status IN (${list(TASK_STATUSES)})`)),
    check("task_title_ck", sql`length(${t.title}) BETWEEN 1 AND 200`),
    check("task_description_ck", sql`${t.description} IS NULL OR length(${t.description}) <= 5000`),
    check("task_position_ck", sql`${t.position} >= 0`),
    check(
      "task_done_ck",
      sql`(${t.doneAt} IS NULL) = (${t.doneBy} IS NULL)
        AND ((${t.status} = 'done') = (${t.doneAt} IS NOT NULL))`,
    ),
    index("task_board_idx").on(t.projectId, t.stage, t.position),
    index("task_assignee_idx")
      .on(t.assigneeId)
      .where(sql`${t.status} = 'open'`),
    index("task_department_idx")
      .on(t.departmentRole)
      .where(sql`${t.status} = 'open'`),
  ],
);

/** A comment on a task: never edited; its author may hide it. */
export const taskComment = projectsSchema.table(
  "task_comment",
  {
    id: uuid().primaryKey(),
    taskId: uuid("task_id").notNull(),
    authorId: uuid("author_id").notNull(),
    body: text().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    check("task_comment_body_ck", sql`length(${t.body}) BETWEEN 1 AND 5000`),
    index("task_comment_task_idx").on(t.taskId, t.createdAt),
  ],
);

/** A file given to a project or one of its tasks (one owner per file). */
export const projectFile = projectsSchema.table(
  "project_file",
  {
    fileId: uuid("file_id").primaryKey(),
    projectId: uuid("project_id").notNull(),
    taskId: uuid("task_id"),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("project_file_project_idx").on(t.projectId),
    index("project_file_task_idx").on(t.taskId),
  ],
);

/**
 * The project history (ADR-058): one row per change to the project, its tasks
 * or its purchase requests, written with the change. Rows are never changed.
 */
export const projectEvent = projectsSchema.table(
  "project_event",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    projectId: uuid("project_id").notNull(),
    taskId: uuid("task_id"),
    type: text().notNull(),
    data: jsonb().notNull().default({}),
    actorId: uuid("actor_id"),
    actorLabel: text("actor_label").notNull(),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("project_event_type_ck", sql`${t.type} ~ '^[a-z][a-z_.]{2,60}$'`),
    index("project_event_project_idx").on(t.projectId, t.id),
    index("project_event_task_idx").on(t.taskId),
  ],
);
