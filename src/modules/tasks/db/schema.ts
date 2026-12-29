import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgSchema,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import {
  MAX_GUESTS,
  MAX_LOCATION,
  MAX_MEETING_DESCRIPTION,
  MAX_MEETING_TITLE,
  MAX_REMINDERS,
  MAX_REPEAT_COUNT,
  MEETING_ANSWERS,
  MEETING_STATUSES,
  REMINDER_CHOICES,
  REPEAT_KINDS,
} from "../engine/calendar";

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
    /** The due time, minutes after midnight Chisinau on a 15-minute step (ADR-099); only with a due day. */
    dueMinute: smallint("due_minute"),
    /** The assignee's reminders before a timed task, in minutes (ADR-099). */
    remindBefore: smallint("remind_before")
      .array()
      .notNull()
      .default(sql`'{}'::smallint[]`),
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
    check(
      "task_due_minute_ck",
      sql`${t.dueMinute} IS NULL OR (${t.dueOn} IS NOT NULL AND ${t.dueMinute} BETWEEN 0 AND 1425 AND ${t.dueMinute} % 15 = 0)`,
    ),
    check(
      "task_remind_before_ck",
      sql.raw(
        `cardinality(remind_before) <= ${MAX_REMINDERS} AND remind_before <@ ARRAY[${REMINDER_CHOICES.join(",")}]::smallint[] AND (cardinality(remind_before) = 0 OR due_minute IS NOT NULL)`,
      ),
    ),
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

/**
 * A meeting (ADR-099): a time, a place, participants and optionally one
 * elevator, project or client (ids only). A repeating meeting is one row with
 * a rule; `last_ends_at` is when its last occurrence ends (null: no end), so
 * a range query needs no expansion in SQL. Never deleted: cancelled.
 */
export const meeting = tasksSchema.table(
  "meeting",
  {
    id: uuid().primaryKey(),
    title: text().notNull(),
    description: text(),
    location: text(),
    guests: text(),
    startsAt: at("starts_at").notNull(),
    endsAt: at("ends_at").notNull(),
    allDay: boolean("all_day").notNull().default(false),
    repeatKind: text("repeat_kind").notNull().default("none"),
    repeatUntil: date("repeat_until", { mode: "string" }),
    repeatCount: integer("repeat_count"),
    lastEndsAt: at("last_ends_at"),
    elevatorId: uuid("elevator_id"),
    projectId: uuid("project_id"),
    clientId: uuid("client_id"),
    organizerId: uuid("organizer_id").notNull(),
    status: text().notNull().default("scheduled"),
    cancelledBy: uuid("cancelled_by"),
    cancelledAt: at("cancelled_at"),
    version: integer().notNull().default(1),
    createdBy: uuid("created_by").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("meeting_status_ck", sql.raw(`status IN (${list(MEETING_STATUSES)})`)),
    check("meeting_repeat_kind_ck", sql.raw(`repeat_kind IN (${list(REPEAT_KINDS)})`)),
    check(
      "meeting_title_ck",
      sql`length(${t.title}) BETWEEN 1 AND ${sql.raw(String(MAX_MEETING_TITLE))}`,
    ),
    check(
      "meeting_text_ck",
      sql`(${t.description} IS NULL OR length(${t.description}) <= ${sql.raw(String(MAX_MEETING_DESCRIPTION))})
        AND (${t.location} IS NULL OR length(${t.location}) <= ${sql.raw(String(MAX_LOCATION))})
        AND (${t.guests} IS NULL OR length(${t.guests}) <= ${sql.raw(String(MAX_GUESTS))})`,
    ),
    check(
      "meeting_times_ck",
      sql`${t.endsAt} > ${t.startsAt} AND ${t.endsAt} - ${t.startsAt} <= interval '14 days 1 hour'`,
    ),
    check(
      "meeting_repeat_ck",
      sql`CASE WHEN ${t.repeatKind} = 'none'
        THEN ${t.repeatUntil} IS NULL AND ${t.repeatCount} IS NULL AND ${t.lastEndsAt} = ${t.endsAt}
        ELSE NOT (${t.repeatUntil} IS NOT NULL AND ${t.repeatCount} IS NOT NULL) END`,
    ),
    check(
      "meeting_repeat_count_ck",
      sql`${t.repeatCount} IS NULL OR ${t.repeatCount} BETWEEN 2 AND ${sql.raw(String(MAX_REPEAT_COUNT))}`,
    ),
    check("meeting_last_ck", sql`${t.lastEndsAt} IS NULL OR ${t.lastEndsAt} >= ${t.endsAt}`),
    check(
      "meeting_one_target_ck",
      sql`num_nonnulls(${t.elevatorId}, ${t.projectId}, ${t.clientId}) <= 1`,
    ),
    check(
      "meeting_cancelled_ck",
      sql`(${t.status} = 'cancelled') = (${t.cancelledAt} IS NOT NULL) AND (${t.cancelledAt} IS NULL) = (${t.cancelledBy} IS NULL)`,
    ),
    check("meeting_version_ck", sql`${t.version} >= 1`),
    index("meeting_range_idx")
      .on(t.startsAt, t.lastEndsAt)
      .where(sql`${t.status} = 'scheduled'`),
    index("meeting_elevator_idx")
      .on(t.elevatorId)
      .where(sql`${t.elevatorId} IS NOT NULL`),
    index("meeting_project_idx")
      .on(t.projectId)
      .where(sql`${t.projectId} IS NOT NULL`),
    index("meeting_client_idx")
      .on(t.clientId)
      .where(sql`${t.clientId} IS NOT NULL`),
  ],
);

/**
 * Who is invited (ADR-099), the organiser included: their answer and their
 * own reminders. Someone taken off a meeting keeps the row with `removed_at`.
 */
export const meetingParticipant = tasksSchema.table(
  "meeting_participant",
  {
    meetingId: uuid("meeting_id")
      .notNull()
      .references(() => meeting.id),
    userId: uuid("user_id").notNull(),
    answer: text().notNull().default("pending"),
    answeredAt: at("answered_at"),
    reminderMinutes: smallint("reminder_minutes")
      .array()
      .notNull()
      .default(sql`'{}'::smallint[]`),
    addedAt: at("added_at").notNull().defaultNow(),
    removedAt: at("removed_at"),
  },
  (t) => [
    primaryKey({ columns: [t.meetingId, t.userId] }),
    check("meeting_participant_answer_ck", sql.raw(`answer IN (${list(MEETING_ANSWERS)})`)),
    check(
      "meeting_participant_reminders_ck",
      sql.raw(
        `cardinality(reminder_minutes) <= ${MAX_REMINDERS} AND reminder_minutes <@ ARRAY[${REMINDER_CHOICES.join(",")}]::smallint[]`,
      ),
    ),
    index("meeting_participant_user_idx")
      .on(t.userId, t.meetingId)
      .where(sql`${t.removedAt} IS NULL`),
  ],
);

/** One cancelled occurrence of a repeating meeting, by the day it starts on (ADR-099). */
export const meetingSkip = tasksSchema.table(
  "meeting_skip",
  {
    meetingId: uuid("meeting_id")
      .notNull()
      .references(() => meeting.id),
    occurrenceOn: date("occurrence_on", { mode: "string" }).notNull(),
    createdBy: uuid("created_by").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.meetingId, t.occurrenceOn] })],
);

/**
 * A reminder sent (ADR-099): one per meeting or task, occurrence, person and
 * choice, so a job that runs twice sends nothing twice.
 */
export const reminderSent = tasksSchema.table(
  "reminder_sent",
  {
    kind: text().notNull(),
    itemId: uuid("item_id").notNull(),
    occurrenceAt: at("occurrence_at").notNull(),
    userId: uuid("user_id").notNull(),
    minutes: smallint().notNull(),
    sentAt: at("sent_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.itemId, t.occurrenceAt, t.userId, t.minutes] }),
    check("reminder_sent_kind_ck", sql`${t.kind} IN ('meeting','task')`),
  ],
);

/**
 * A person's private calendar link (ADR-099): the SHA-256 of a random secret
 * that only the person saw once. A new link revokes the old one.
 */
export const calendarFeed = tasksSchema.table(
  "calendar_feed",
  {
    id: uuid().primaryKey(),
    userId: uuid("user_id").notNull(),
    tokenHash: text("token_hash").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
    revokedAt: at("revoked_at"),
    lastReadAt: at("last_read_at"),
  },
  (t) => [
    check("calendar_feed_hash_ck", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    uniqueIndex("calendar_feed_hash_uq").on(t.tokenHash),
    uniqueIndex("calendar_feed_live_uq")
      .on(t.userId)
      .where(sql`${t.revokedAt} IS NULL`),
  ],
);
