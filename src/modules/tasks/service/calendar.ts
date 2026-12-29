import type { z } from "zod";

import { notifyUsers } from "@/modules/notifications";
import { actingUser, type ActorContext, authorize, can, systemActor } from "@/platform/actor";
import { type DbExecutor, inTransaction } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";

import {
  insertReminderSent,
  type MeetingRow,
  selectDatedTasks,
  selectMeetingsInRange,
  selectParticipants,
  selectSentReminders,
  selectSkips,
  selectTimedTasksWithReminders,
} from "../db/calendar";
import {
  type MeetingAnswer,
  plusDays,
  type ReminderItem,
  remindersDue,
  type RepeatKind,
  taskSlot,
} from "../engine/calendar";
import type { TaskPriority } from "../engine/tasks";
import { listCalendarSchema } from "../schemas";
import { CHISINAU, occurrencesOf } from "./meetings";
import { emitTaskNotice } from "./tasks";

/*
 * The Tasks calendar (ADR-099): a person's dated tasks and the meetings they
 * are in over a range, and colleagues' meetings as busy time (Max
 * 2026-12-29: "Colleagues as Busy blocks"; tasks.manage sees them in full).
 * Project board tasks are added by the page (the projects module), as on the
 * List. The worker job `tasks.calendar-reminders` sends the reminders people
 * set before meetings and timed tasks.
 */

const WORK = "tasks.work" as const;
const MANAGE = "tasks.manage" as const;
const MEETINGS_SHOWN = 1000;
const TASKS_SHOWN = 1000;
const REMINDERS_PER_RUN = 500;
/** Meetings read per reminder run; old endless series count too, so well above what staff plan. */
const MEETING_ROWS_PER_RUN = 5000;
/** The job looks a day and a bit ahead (the longest reminder) and a little back (the grace). */
const LOOK_BACK_MS = 10 * 60_000;
const LOOK_AHEAD_MS = 1450 * 60_000;

export interface CalendarTask {
  kind: "task";
  id: string;
  version: number;
  title: string;
  dueOn: string;
  dueMinute: number | null;
  /** A timed task's slot; null for an all-day item. */
  start: Date | null;
  end: Date | null;
  status: "open" | "done";
  priority: TaskPriority;
  assigneeId: string;
  createdBy: string;
  canMove: boolean;
}

export interface CalendarMeeting {
  kind: "meeting";
  id: string;
  version: number;
  /** The start day of this occurrence (the key to cancel or edit from it). */
  occurrenceOn: string;
  title: string;
  location: string | null;
  start: Date;
  end: Date;
  allDay: boolean;
  repeatKind: RepeatKind;
  organizerId: string;
  /** The reader's answer, or null when they are not invited (tasks.manage viewing a colleague). */
  myAnswer: MeetingAnswer | null;
  /** The people on screen (the reader and those picked) who take part. */
  userIds: string[];
  canMove: boolean;
}

/** A colleague's meeting the reader is not in: who and when only. */
export interface CalendarBusy {
  kind: "busy";
  userId: string;
  start: Date;
  end: Date;
  allDay: boolean;
}

export type CalendarItem = CalendarTask | CalendarMeeting | CalendarBusy;

/** The reader's calendar over a range, with the picked colleagues' meetings as busy time. */
export async function listCalendar(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof listCalendarSchema>,
): Promise<CalendarItem[]> {
  authorize(ctx, WORK);
  const data = listCalendarSchema.parse(input);
  const me = actingUser(ctx, WORK);
  const range = { from: new Date(data.from), to: new Date(data.to) };
  const manage = can(ctx, MANAGE);

  const tasks = await selectDatedTasks(db, {
    userId: me,
    side: data.side,
    fromDay: CHISINAU.toWall(range.from).day,
    toDay: CHISINAU.toWall(new Date(range.to.getTime() - 1)).day,
    limit: TASKS_SHOWN,
  });
  const items: CalendarItem[] = tasks.map((t) => {
    const slot = t.dueMinute === null ? null : taskSlot(t.dueOn!, t.dueMinute, CHISINAU);
    return {
      kind: "task",
      id: t.id,
      version: t.version,
      title: t.title,
      dueOn: t.dueOn!,
      dueMinute: t.dueMinute,
      start: slot?.start ?? null,
      end: slot?.end ?? null,
      status: t.status === "done" ? "done" : "open",
      priority: t.priority as TaskPriority,
      assigneeId: t.assigneeId,
      createdBy: t.createdBy,
      canMove: t.status === "open" && (manage || t.createdBy === me),
    };
  });

  const people = [...new Set([me, ...data.people])];
  const rows = await selectMeetingsInRange(db, range, { userIds: people, limit: MEETINGS_SHOWN });
  const ids = rows.map((r) => r.id);
  const participants = await selectParticipants(db, ids);
  const skips = await selectSkips(db, ids);
  for (const row of rows) {
    const inIt = participants.filter((p) => p.meetingId === row.id);
    const mine = inIt.find((p) => p.userId === me);
    const onScreen = inIt.filter((p) => people.includes(p.userId)).map((p) => p.userId);
    // Someone who is not going is free then, as findBusy says too.
    const busy = inIt
      .filter((p) => p.userId !== me && people.includes(p.userId) && p.answer !== "not_going")
      .map((p) => p.userId);
    const visible = Boolean(mine) || manage || row.organizerId === me;
    for (const o of occurrencesOf(row, skips.get(row.id), range)) {
      if (visible) {
        items.push(
          meetingItem(row, o, (mine?.answer as MeetingAnswer) ?? null, onScreen, me, manage),
        );
      } else {
        for (const userId of busy) {
          items.push({ kind: "busy", userId, start: o.start, end: o.end, allDay: row.allDay });
        }
      }
    }
  }
  return items;
}

function meetingItem(
  row: MeetingRow,
  o: { day: string; start: Date; end: Date },
  answer: MeetingAnswer | null,
  userIds: string[],
  me: string,
  manage: boolean,
): CalendarMeeting {
  return {
    kind: "meeting",
    id: row.id,
    version: row.version,
    occurrenceOn: o.day,
    title: row.title,
    location: row.location,
    start: o.start,
    end: o.end,
    allDay: row.allDay,
    repeatKind: row.repeatKind as RepeatKind,
    organizerId: row.organizerId,
    myAnswer: answer,
    userIds,
    canMove: row.repeatKind === "none" && (manage || row.organizerId === me),
  };
}

export interface ReminderDeps {
  now?: () => Date;
  /** The worker logs a reminder that failed (the others still go). */
  onError?: (itemId: string, error: unknown) => void;
}

/**
 * Worker job `tasks.calendar-reminders` (every minute): sends the reminders
 * people set before meetings and timed tasks, once per occurrence, person
 * and choice (`tasks.reminder_sent`). Someone who answered Not going gets
 * none. Each in its own transaction, so one that fails never holds back the
 * others. Returns how many it sent.
 */
export async function sendCalendarReminders(
  db: DbExecutor,
  deps: ReminderDeps = {},
): Promise<number> {
  const now = (deps.now ?? (() => new Date()))();
  const ctx = systemActor("worker:tasks.calendar-reminders", [WORK], { requestId: newId(now) });
  const range = {
    from: new Date(now.getTime() - LOOK_BACK_MS),
    to: new Date(now.getTime() + LOOK_AHEAD_MS),
  };

  const rows = await selectMeetingsInRange(db, range, {
    reminders: true,
    limit: MEETING_ROWS_PER_RUN,
  });
  const ids = rows.map((r) => r.id);
  const participants = await selectParticipants(db, ids);
  const skips = await selectSkips(db, ids);
  const byMeeting = new Map(rows.map((r) => [r.id, r]));
  const meetingItems: ReminderItem[] = rows.flatMap((row) =>
    occurrencesOf(row, skips.get(row.id), range).map((o) => ({
      itemId: row.id,
      start: o.start,
      reminders: participants
        .filter((p) => p.meetingId === row.id && p.answer !== "not_going")
        .map((p) => ({ userId: p.userId, minutes: p.reminderMinutes })),
    })),
  );

  const today = CHISINAU.toWall(now).day;
  const tasks = await selectTimedTasksWithReminders(
    db,
    plusDays(today, -1),
    plusDays(today, 2),
    REMINDERS_PER_RUN,
  );
  const byTask = new Map(tasks.map((t) => [t.id, t]));
  const taskItems: ReminderItem[] = tasks.map((t) => ({
    itemId: t.id,
    start: taskSlot(t.dueOn!, t.dueMinute!, CHISINAU).start,
    reminders: [{ userId: t.assigneeId, minutes: t.remindBefore }],
  }));

  // Reminders stay "due" until the start, so the ones sent already are left out
  // before the cap; the insert below is still the guard against a parallel run.
  const candidates = [
    ...remindersDue(meetingItems, now).map((r) => ({ ...r, kind: "meeting" as const })),
    ...remindersDue(taskItems, now).map((r) => ({ ...r, kind: "task" as const })),
  ];
  const sentKey = (r: { itemId: string; occurrenceStart: Date; userId: string; minutes: number }) =>
    `${r.itemId}|${r.occurrenceStart.getTime()}|${r.userId}|${r.minutes}`;
  const sentAlready = new Set(
    (await selectSentReminders(db, [...new Set(candidates.map((r) => r.itemId))])).map((s) =>
      sentKey({ ...s, occurrenceStart: s.occurrenceAt }),
    ),
  );
  const due = candidates.filter((r) => !sentAlready.has(sentKey(r))).slice(0, REMINDERS_PER_RUN);

  let sent = 0;
  for (const r of due) {
    try {
      sent += await inTransaction(db, async (tx) => {
        const first = await insertReminderSent(tx, {
          kind: r.kind,
          itemId: r.itemId,
          occurrenceAt: r.occurrenceStart,
          userId: r.userId,
          minutes: r.minutes,
          sentAt: now,
        });
        if (!first) return 0;
        if (r.kind === "meeting") {
          const row = byMeeting.get(r.itemId)!;
          await notifyUsers(tx, ctx, {
            template: "tasks.meeting.reminder",
            userIds: [r.userId],
            data: {
              meetingId: row.id,
              title: row.title,
              startsAt: r.occurrenceStart.toISOString(),
            },
          });
          return 1;
        }
        const t = byTask.get(r.itemId)!;
        const reached = await notifyUsers(tx, ctx, {
          template: "tasks.task.reminder",
          userIds: [r.userId],
          data: { taskId: t.id, title: t.title },
        });
        // Task reminders reach Telegram with their own message and buttons (ADR-089).
        if (reached > 0) {
          await emitTaskNotice(tx, ctx, {
            taskId: t.id,
            userId: r.userId,
            title: t.title,
            dueOn: t.dueOn,
            kind: "reminder",
          });
        }
        return 1;
      });
    } catch (error) {
      deps.onError?.(r.itemId, error);
    }
  }
  return sent;
}
