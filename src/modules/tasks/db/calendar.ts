import { and, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import {
  calendarFeed,
  meeting,
  meetingParticipant,
  meetingSkip,
  reminderSent,
  task,
} from "./schema";

/** Data access for the Tasks calendar (ADR-099). Only this module touches these tables. */
export type MeetingRow = typeof meeting.$inferSelect;
export type ParticipantRow = typeof meetingParticipant.$inferSelect;
export type CalendarFeedRow = typeof calendarFeed.$inferSelect;
type TaskRow = typeof task.$inferSelect;

export async function insertMeeting(
  db: DbExecutor,
  row: typeof meeting.$inferInsert,
): Promise<void> {
  await db.insert(meeting).values(row);
}

export async function selectMeeting(
  db: DbExecutor,
  id: string,
  opts: { lock?: boolean } = {},
): Promise<MeetingRow | undefined> {
  const query = db.select().from(meeting).where(eq(meeting.id, id));
  const [row] = await (opts.lock ? query.for("update") : query);
  return row;
}

type MeetingSet = Partial<
  Omit<MeetingRow, "id" | "version" | "createdBy" | "createdAt" | "updatedBy" | "updatedAt">
>;

export async function updateMeetingRow(
  db: DbExecutor,
  id: string,
  set: MeetingSet,
  by: string,
  at: Date,
): Promise<void> {
  await db
    .update(meeting)
    .set({ ...set, updatedBy: by, updatedAt: at, version: sql`${meeting.version} + 1` })
    .where(eq(meeting.id, id));
}

/** Meeting ids where one of these people is a participant (not removed). */
function withParticipants(db: DbExecutor, userIds: readonly string[]) {
  return inArray(
    meeting.id,
    db
      .select({ id: meetingParticipant.meetingId })
      .from(meetingParticipant)
      .where(
        and(inArray(meetingParticipant.userId, [...userIds]), isNull(meetingParticipant.removedAt)),
      ),
  );
}

/** Meeting ids where someone has a reminder (the reminder job). */
function withReminders(db: DbExecutor) {
  return inArray(
    meeting.id,
    db
      .select({ id: meetingParticipant.meetingId })
      .from(meetingParticipant)
      .where(
        and(
          isNull(meetingParticipant.removedAt),
          sql`cardinality(${meetingParticipant.reminderMinutes}) > 0`,
        ),
      ),
  );
}

/**
 * Scheduled meetings that may have an occurrence in [from, to): the first
 * starts before `to` and the last ends after `from` (or never). With
 * `userIds`, only those where one of them takes part.
 */
export async function selectMeetingsInRange(
  db: DbExecutor,
  range: { from: Date; to: Date },
  opts: { userIds?: readonly string[]; reminders?: boolean; limit: number },
): Promise<MeetingRow[]> {
  if (opts.userIds !== undefined && opts.userIds.length === 0) return [];
  return db
    .select()
    .from(meeting)
    .where(
      and(
        eq(meeting.status, "scheduled"),
        lt(meeting.startsAt, range.to),
        or(isNull(meeting.lastEndsAt), gt(meeting.lastEndsAt, range.from)),
        opts.userIds ? withParticipants(db, opts.userIds) : undefined,
        opts.reminders ? withReminders(db) : undefined,
      ),
    )
    .orderBy(meeting.startsAt, meeting.id)
    .limit(opts.limit);
}

export async function insertParticipants(
  db: DbExecutor,
  rows: readonly (typeof meetingParticipant.$inferInsert)[],
): Promise<void> {
  if (rows.length === 0) return;
  await db.insert(meetingParticipant).values([...rows]);
}

/** Participants of these meetings; removed ones only when asked. */
export async function selectParticipants(
  db: DbExecutor,
  meetingIds: readonly string[],
  opts: { removed?: boolean; lock?: boolean } = {},
): Promise<ParticipantRow[]> {
  if (meetingIds.length === 0) return [];
  const query = db
    .select()
    .from(meetingParticipant)
    .where(
      and(
        inArray(meetingParticipant.meetingId, [...meetingIds]),
        opts.removed ? undefined : isNull(meetingParticipant.removedAt),
      ),
    )
    .orderBy(meetingParticipant.addedAt, meetingParticipant.userId);
  return opts.lock ? query.for("update") : query;
}

export async function updateParticipant(
  db: DbExecutor,
  meetingId: string,
  userId: string,
  set: Partial<
    Pick<ParticipantRow, "answer" | "answeredAt" | "reminderMinutes" | "removedAt" | "addedAt">
  >,
): Promise<void> {
  await db
    .update(meetingParticipant)
    .set(set)
    .where(and(eq(meetingParticipant.meetingId, meetingId), eq(meetingParticipant.userId, userId)));
}

/** Cancelled occurrence days by meeting. */
export async function selectSkips(
  db: DbExecutor,
  meetingIds: readonly string[],
): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  if (meetingIds.length === 0) return out;
  const rows = await db
    .select({ meetingId: meetingSkip.meetingId, day: meetingSkip.occurrenceOn })
    .from(meetingSkip)
    .where(inArray(meetingSkip.meetingId, [...meetingIds]));
  for (const r of rows) out.set(r.meetingId, (out.get(r.meetingId) ?? new Set()).add(r.day));
  return out;
}

/** Cancels one occurrence; false when it was cancelled already. */
export async function insertSkip(
  db: DbExecutor,
  row: typeof meetingSkip.$inferInsert,
): Promise<boolean> {
  const inserted = await db
    .insert(meetingSkip)
    .values(row)
    .onConflictDoNothing()
    .returning({ day: meetingSkip.occurrenceOn });
  return inserted.length > 0;
}

/**
 * General tasks with a due day in [fromDay, toDay], given to this person
 * (mine) or by them to others (given); open and done (shown faded), not
 * cancelled.
 */
export async function selectDatedTasks(
  db: DbExecutor,
  filter: {
    userId: string;
    side: "mine" | "given";
    fromDay: string;
    toDay: string;
    limit: number;
  },
): Promise<TaskRow[]> {
  const who =
    filter.side === "mine"
      ? eq(task.assigneeId, filter.userId)
      : and(eq(task.createdBy, filter.userId), sql`${task.assigneeId} <> ${filter.userId}`);
  return db
    .select()
    .from(task)
    .where(
      and(
        who,
        sql`${task.dueOn} BETWEEN ${filter.fromDay} AND ${filter.toDay}`,
        sql`${task.status} <> 'cancelled'`,
      ),
    )
    .orderBy(task.dueOn, task.dueMinute, task.id)
    .limit(filter.limit);
}

/** Open timed tasks with a reminder, due between these days (the reminder job). */
export async function selectTimedTasksWithReminders(
  db: DbExecutor,
  fromDay: string,
  toDay: string,
  limit: number,
): Promise<TaskRow[]> {
  return db
    .select()
    .from(task)
    .where(
      and(
        eq(task.status, "open"),
        sql`${task.dueMinute} IS NOT NULL`,
        sql`cardinality(${task.remindBefore}) > 0`,
        sql`${task.dueOn} BETWEEN ${fromDay} AND ${toDay}`,
      ),
    )
    .orderBy(task.dueOn, task.dueMinute, task.id)
    .limit(limit);
}

/** Reminders already sent for these meetings or tasks (the job leaves them out before its cap). */
export async function selectSentReminders(
  db: DbExecutor,
  itemIds: readonly string[],
): Promise<{ itemId: string; occurrenceAt: Date; userId: string; minutes: number }[]> {
  if (itemIds.length === 0) return [];
  return db
    .select({
      itemId: reminderSent.itemId,
      occurrenceAt: reminderSent.occurrenceAt,
      userId: reminderSent.userId,
      minutes: reminderSent.minutes,
    })
    .from(reminderSent)
    .where(inArray(reminderSent.itemId, [...itemIds]));
}

/** Records a reminder as sent; false when another run sent it already. */
export async function insertReminderSent(
  db: DbExecutor,
  row: typeof reminderSent.$inferInsert,
): Promise<boolean> {
  const inserted = await db
    .insert(reminderSent)
    .values(row)
    .onConflictDoNothing()
    .returning({ itemId: reminderSent.itemId });
  return inserted.length > 0;
}

/** Serialises link changes of one person for the rest of the transaction. */
export async function lockFeedOwner(db: DbExecutor, userId: string): Promise<void> {
  await db.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext('tasks.calendar_feed'), hashtext(${userId}))`,
  );
}

export async function insertFeed(
  db: DbExecutor,
  row: typeof calendarFeed.$inferInsert,
): Promise<void> {
  await db.insert(calendarFeed).values(row);
}

/** Revokes the person's live link, if any; returns its id. */
export async function revokeFeed(db: DbExecutor, userId: string, at: Date): Promise<string | null> {
  const rows = await db
    .update(calendarFeed)
    .set({ revokedAt: at })
    .where(and(eq(calendarFeed.userId, userId), isNull(calendarFeed.revokedAt)))
    .returning({ id: calendarFeed.id });
  return rows[0]?.id ?? null;
}

export async function selectLiveFeed(
  db: DbExecutor,
  where: { userId: string } | { tokenHash: string },
): Promise<CalendarFeedRow | undefined> {
  const match =
    "userId" in where
      ? eq(calendarFeed.userId, where.userId)
      : eq(calendarFeed.tokenHash, where.tokenHash);
  const [row] = await db
    .select()
    .from(calendarFeed)
    .where(and(match, isNull(calendarFeed.revokedAt)));
  return row;
}

export async function touchFeed(db: DbExecutor, id: string, at: Date): Promise<void> {
  await db.update(calendarFeed).set({ lastReadAt: at }).where(eq(calendarFeed.id, id));
}
