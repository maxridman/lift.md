import { z } from "zod";

import {
  MAX_GUESTS,
  MAX_LOCATION,
  MAX_MEETING_DAYS,
  MAX_MEETING_DESCRIPTION,
  MAX_MEETING_TITLE,
  MAX_PARTICIPANTS,
  MAX_RANGE_DAYS,
  MAX_REMINDERS,
  MAX_REPEAT_COUNT,
  REMINDER_CHOICES,
  REPEAT_KINDS,
} from "./engine/calendar";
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
  /** A client is offered for meetings only (tasks link an elevator or a project). */
  kind: "elevator" | "project" | "client";
  id: string;
  label: string;
  /** The elevator's client; nothing for a project. */
  hint: string | null;
}

/** "HH:MM" on a 15-minute step, or empty (no time). */
const dueTime = z
  .string()
  .trim()
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^([01]\d|2[0-3]):(00|15|30|45)$/.test(v), { message: "due_time" });

/** Reminders before a meeting or a timed task: up to three of the choices, no repeats (ADR-099). */
export const reminderMinutesSchema = z
  .array(z.coerce.number().pipe(z.union(REMINDER_CHOICES.map((m) => z.literal(m)))))
  .max(MAX_REMINDERS)
  .transform((v) => [...new Set(v)].sort((a, b) => a - b));

/**
 * A task's due day, and optionally its time and the assignee's reminders
 * before it (ADR-099): a time needs a day, and reminders need a time.
 */
const taskDue = {
  dueOn: z.iso.date().nullish(),
  dueTime,
  remindBefore: reminderMinutesSchema.default([]),
};
const dueRules = <
  T extends { dueOn?: string | null; dueTime: string | null; remindBefore: number[] },
>(
  v: T,
  ctx: z.RefinementCtx,
) => {
  if (v.dueTime !== null && !v.dueOn)
    ctx.addIssue({ code: "custom", path: ["dueTime"], message: "due_time_needs_day" });
  if (v.remindBefore.length > 0 && v.dueTime === null)
    ctx.addIssue({ code: "custom", path: ["remindBefore"], message: "reminder_needs_time" });
};

export const createTaskSchema = z
  .object({
    title: z.string().trim().min(1).max(MAX_TITLE),
    description: optText(MAX_DESCRIPTION),
    assigneeId: z.uuid(),
    ...taskDue,
    priority: z.enum(TASK_PRIORITIES).default("standard"),
    ...taskTarget,
  })
  .superRefine(dueRules);

export const updateTaskSchema = z
  .object({
    id: z.uuid(),
    version: z.number().int().min(1),
    title: z.string().trim().min(1).max(MAX_TITLE),
    description: optText(MAX_DESCRIPTION),
    ...taskDue,
    priority: z.enum(TASK_PRIORITIES).default("standard"),
    ...taskTarget,
  })
  .superRefine(dueRules);

/** Dragging a task on the calendar (ADR-099): a new due day and, in a time grid, a time. */
export const rescheduleTaskSchema = z.object({
  id: z.uuid(),
  version: z.number().int().min(1),
  dueOn: z.iso.date(),
  dueTime,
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

/* ---- Meetings (ADR-099) ---- */

const meetingTime = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: "time" });

/** Start and end on the wall clock (Chisinau); an all-day meeting has days only. */
const meetingWhen = {
  allDay: z.boolean().default(false),
  startDay: z.iso.date(),
  startTime: meetingTime.nullish(),
  endDay: z.iso.date(),
  endTime: meetingTime.nullish(),
};

const repeatSchema = z
  .object({
    kind: z.enum(REPEAT_KINDS).default("none"),
    until: z.iso
      .date()
      .nullish()
      .transform((v) => v ?? null),
    count: z.coerce
      .number()
      .int()
      .min(2)
      .max(MAX_REPEAT_COUNT)
      .nullish()
      .transform((v) => v ?? null),
  })
  .refine((v) => !(v.until !== null && v.count !== null), {
    message: "repeat_until_or_count",
    path: ["count"],
  })
  .refine((v) => v.kind !== "none" || (v.until === null && v.count === null), {
    message: "repeat_none",
    path: ["kind"],
  });

const meetingFields = {
  title: z.string().trim().min(1).max(MAX_MEETING_TITLE),
  description: optText(MAX_MEETING_DESCRIPTION),
  location: optText(MAX_LOCATION),
  guests: optText(MAX_GUESTS),
  ...meetingWhen,
  repeat: repeatSchema.default({ kind: "none", until: null, count: null }),
  /** Staff invited besides the organiser. */
  participantIds: z.array(z.uuid()).max(MAX_PARTICIPANTS).default([]),
  elevatorId: z.uuid().nullish(),
  projectId: z.uuid().nullish(),
  clientId: z.uuid().nullish(),
};

const whenRules = <
  T extends { allDay: boolean; startTime?: string | null; endTime?: string | null },
>(
  v: T,
  ctx: z.RefinementCtx,
) => {
  if (!v.allDay && (!v.startTime || !v.endTime)) {
    ctx.addIssue({
      code: "custom",
      path: [v.startTime ? "endTime" : "startTime"],
      message: "time",
    });
  }
};

export const createMeetingSchema = z
  .object({
    ...meetingFields,
    /** Everyone's starting reminders (the organiser's choice); each person changes their own. */
    reminders: reminderMinutesSchema.optional(),
  })
  .superRefine(whenRules);

/**
 * An edit by the organiser. For a repeating meeting, `fromDay` is the
 * occurrence the edit starts from: earlier occurrences keep the old details.
 */
export const updateMeetingSchema = z
  .object({
    id: z.uuid(),
    version: z.number().int().min(1),
    fromDay: z.iso.date().nullish(),
    ...meetingFields,
  })
  .superRefine(whenRules);

/** Dragging a single meeting on the calendar: new start and end instants. */
export const moveMeetingSchema = z
  .object({
    id: z.uuid(),
    version: z.number().int().min(1),
    startsAt: z.iso.datetime({ offset: true }),
    endsAt: z.iso.datetime({ offset: true }),
    allDay: z.boolean().default(false),
  })
  .refine((v) => new Date(v.endsAt) > new Date(v.startsAt), {
    message: "meeting_end",
    path: ["endsAt"],
  });

/** Cancel the whole meeting, or one occurrence of a series (its start day). */
export const cancelMeetingSchema = z.object({
  id: z.uuid(),
  version: z.number().int().min(1).optional(),
  occurrenceOn: z.iso.date().nullish(),
});

export const answerMeetingSchema = z.object({
  id: z.uuid(),
  answer: z.enum(["going", "not_going", "maybe"]),
});

export const setMeetingRemindersSchema = z.object({
  id: z.uuid(),
  minutes: reminderMinutesSchema,
});

export const meetingIdSchema = z.object({ id: z.uuid() });

/** A calendar range: at most MAX_RANGE_DAYS, plus whose meetings to overlay as busy (up to 10 people). */
export const listCalendarSchema = z
  .object({
    from: z.iso.datetime({ offset: true }),
    to: z.iso.datetime({ offset: true }),
    side: z.enum(["mine", "given"]).default("mine"),
    people: z.array(z.uuid()).max(10).default([]),
  })
  .refine((v) => new Date(v.to) > new Date(v.from), { message: "range", path: ["to"] })
  .refine(
    (v) =>
      new Date(v.to).getTime() - new Date(v.from).getTime() <= (MAX_RANGE_DAYS + 1) * 86_400_000,
    { message: "range_too_long", path: ["to"] },
  );

/** Who is busy at one meeting's time: the span is at most one meeting long (14 days and the clock change hour). */
export const findBusySchema = z
  .object({
    participantIds: z.array(z.uuid()).max(MAX_PARTICIPANTS),
    startsAt: z.iso.datetime({ offset: true }),
    endsAt: z.iso.datetime({ offset: true }),
    meetingId: z.uuid().nullish(),
  })
  .refine(
    (v) => {
      const span = new Date(v.endsAt).getTime() - new Date(v.startsAt).getTime();
      return span > 0 && span <= MAX_MEETING_DAYS * 86_400_000 + 3_600_000;
    },
    { message: "range_too_long", path: ["endsAt"] },
  );
