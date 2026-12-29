import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { listStaff } from "@/modules/identity";
import { type NotificationTemplate, notifyUsers } from "@/modules/notifications";
import { actingUser, type ActorContext, authorize, can } from "@/platform/actor";
import { chisinauInstant, chisinauWall } from "@/platform/dates";
import { type DbExecutor, inTransaction } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, Forbidden, NotFound } from "@/platform/problem";

import {
  insertMeeting,
  insertParticipants,
  insertSkip,
  type MeetingRow,
  type ParticipantRow,
  selectMeeting,
  selectMeetingsInRange,
  selectParticipants,
  selectSkips,
  updateMeetingRow,
  updateParticipant,
} from "../db/calendar";
import {
  DEFAULT_REMINDERS,
  expandOccurrences,
  isOccurrenceDay,
  MAX_MEETING_DAYS,
  type MeetingAnswer,
  type MeetingStatus,
  type Occurrence,
  overlaps,
  parseMinute,
  plusDays,
  type RepeatKind,
  type RepeatRule,
  seriesDays,
  seriesEnd,
  type Zone,
} from "../engine/calendar";
import {
  answerMeetingSchema,
  cancelMeetingSchema,
  createMeetingSchema,
  findBusySchema,
  meetingIdSchema,
  moveMeetingSchema,
  setMeetingRemindersSchema,
  updateMeetingSchema,
} from "../schemas";

/*
 * Meetings on the Tasks calendar (ADR-099, Max 2026-12-29). Anyone with
 * tasks.work plans one and invites active staff who hold tasks.work; the
 * organiser (or tasks.manage) changes and cancels it; each participant
 * answers and sets their own reminders. A person sees the meetings they are
 * in; colleagues' other meetings are only busy time (Max: "Colleagues as
 * Busy blocks"); tasks.manage sees all. Every change writes an audit row in
 * the same transaction, and participants hear of it through the bell (and
 * Telegram, ADR-097).
 */

export interface Deps {
  now?: () => Date;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

const WORK = "tasks.work" as const;
const MANAGE = "tasks.manage" as const;

/** Chisinau, the business time zone (the engine has none of its own). */
export const CHISINAU: Zone = { toWall: chisinauWall, fromWall: chisinauInstant };

/** One occurrence at most 14 days, plus a daylight saving hour of slack. */
const MAX_SPAN_MS = MAX_MEETING_DAYS * 86_400_000 + 3_600_000;
const NO_REPEAT: RepeatRule = { kind: "none", until: null, count: null };

export interface Participant {
  userId: string;
  name: string;
  answer: MeetingAnswer;
  reminderMinutes: number[];
}

export interface Meeting {
  id: string;
  version: number;
  title: string;
  description: string | null;
  location: string | null;
  guests: string | null;
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
  repeat: RepeatRule;
  status: MeetingStatus;
  organizerId: string;
  elevatorId: string | null;
  projectId: string | null;
  clientId: string | null;
  participants: Participant[];
  /** Days of cancelled single occurrences. */
  skips: string[];
  canEdit: boolean;
}

export function meetingRepeatOf(
  row: Pick<MeetingRow, "repeatKind" | "repeatUntil" | "repeatCount">,
): RepeatRule {
  return {
    kind: row.repeatKind as RepeatKind,
    until: row.repeatUntil,
    count: row.repeatCount,
  };
}

function timesOf(row: MeetingRow) {
  return { startsAt: row.startsAt, endsAt: row.endsAt, repeat: meetingRepeatOf(row) };
}

function isOrganizer(ctx: ActorContext, row: Pick<MeetingRow, "organizerId">): boolean {
  if (can(ctx, MANAGE)) return true;
  return actingUser(ctx, WORK) === row.organizerId;
}

/** Visible to its participants (not removed), its organiser and tasks.manage. */
export function canSeeMeeting(
  ctx: ActorContext,
  row: Pick<MeetingRow, "organizerId">,
  participants: readonly Pick<ParticipantRow, "userId" | "removedAt">[],
): boolean {
  if (can(ctx, MANAGE)) return true;
  const me = actingUser(ctx, WORK);
  return row.organizerId === me || participants.some((p) => p.userId === me && !p.removedAt);
}

interface WallTimes {
  allDay: boolean;
  startDay: string;
  startTime?: string | null;
  endDay: string;
  endTime?: string | null;
}

/** The instants of a start and end given on the wall clock; all day covers whole days. */
function instantsOf(data: WallTimes): { startsAt: Date; endsAt: Date } {
  if (data.allDay) {
    return {
      startsAt: CHISINAU.fromWall({ day: data.startDay, minute: 0 }),
      endsAt: CHISINAU.fromWall({ day: plusDays(data.endDay, 1), minute: 0 }),
    };
  }
  return {
    startsAt: CHISINAU.fromWall({
      day: data.startDay,
      minute: parseMinute(data.startTime ?? "") ?? 0,
    }),
    endsAt: CHISINAU.fromWall({ day: data.endDay, minute: parseMinute(data.endTime ?? "") ?? 0 }),
  };
}

function assertTimes(startsAt: Date, endsAt: Date): void {
  if (endsAt <= startsAt) {
    throw new Conflict("meeting_end", [{ path: "endTime", code: "meeting_end" }]);
  }
  if (endsAt.getTime() - startsAt.getTime() > MAX_SPAN_MS) {
    throw new Conflict("meeting_too_long", [{ path: "endDay", code: "meeting_too_long" }]);
  }
}

function assertRepeat(rule: RepeatRule, firstDay: string): void {
  if (rule.until !== null && rule.until < firstDay) {
    throw new Conflict("repeat_until_before_start", [
      { path: "repeat.until", code: "repeat_until_before_start" },
    ]);
  }
}

function assertOneTarget(data: {
  elevatorId?: string | null;
  projectId?: string | null;
  clientId?: string | null;
}): void {
  if ([data.elevatorId, data.projectId, data.clientId].filter(Boolean).length > 1) {
    throw new Conflict("meeting_one_target");
  }
}

/** Every person invited is active staff who can work on tasks. */
async function assertInvitable(
  db: DbExecutor,
  ctx: ActorContext,
  userIds: readonly string[],
): Promise<void> {
  if (userIds.length === 0) return;
  const staff = new Set((await listStaff(db, ctx, { permission: WORK })).map((s) => s.id));
  if (userIds.some((id) => !staff.has(id))) {
    throw new Conflict("meeting_participant_no_access", [
      { path: "participantIds", code: "meeting_participant_no_access" },
    ]);
  }
}

/** The next occurrence's start from `from` (or the first one), for a notice. */
function nextStart(row: MeetingRow, skips: ReadonlySet<string>, from: Date): Date {
  const next = occurrencesOf(row, skips, {
    from,
    to: new Date(from.getTime() + 400 * 86_400_000),
  })[0];
  return next?.start ?? row.startsAt;
}

async function notifyMeeting(
  db: DbExecutor,
  ctx: ActorContext,
  template: NotificationTemplate,
  userIds: readonly string[],
  data: { meetingId: string; title: string; startsAt: Date },
): Promise<void> {
  if (userIds.length === 0) return;
  await notifyUsers(db, ctx, {
    template,
    userIds: [...userIds],
    data: { meetingId: data.meetingId, title: data.title, startsAt: data.startsAt.toISOString() },
  });
}

/** Plans a meeting; the organiser takes part and is Going. Returns its id. */
export async function createMeeting(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof createMeetingSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, WORK);
  const data = createMeetingSchema.parse(input);
  const by = actingUser(ctx, WORK);
  assertOneTarget(data);
  const { startsAt, endsAt } = instantsOf(data);
  assertTimes(startsAt, endsAt);
  assertRepeat(data.repeat, data.startDay);
  const invited = [...new Set(data.participantIds)].filter((id) => id !== by);
  await assertInvitable(db, ctx, invited);
  const at = clock(deps);
  const id = newId(at);
  const reminders = data.reminders ?? [...DEFAULT_REMINDERS];
  const lastEndsAt = seriesEnd({ startsAt, endsAt, repeat: data.repeat }, CHISINAU);
  await inTransaction(db, async (tx) => {
    await insertMeeting(tx, {
      id,
      title: data.title,
      description: data.description,
      location: data.location,
      guests: data.guests,
      startsAt,
      endsAt,
      allDay: data.allDay,
      repeatKind: data.repeat.kind,
      repeatUntil: data.repeat.until,
      repeatCount: data.repeat.count,
      lastEndsAt,
      elevatorId: data.elevatorId ?? null,
      projectId: data.projectId ?? null,
      clientId: data.clientId ?? null,
      organizerId: by,
      createdBy: by,
      createdAt: at,
      updatedBy: by,
      updatedAt: at,
    });
    await insertParticipants(tx, [
      {
        meetingId: id,
        userId: by,
        answer: "going",
        answeredAt: at,
        reminderMinutes: reminders,
        addedAt: at,
      },
      ...invited.map((userId) => ({
        meetingId: id,
        userId,
        reminderMinutes: reminders,
        addedAt: at,
      })),
    ]);
    await recordAudit(tx, ctx, {
      action: "tasks.meeting.create",
      entityType: "meeting",
      entityId: id,
      before: null,
      after: {
        title: data.title,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        allDay: data.allDay,
        repeat: data.repeat,
        participants: invited,
        elevatorId: data.elevatorId ?? null,
        projectId: data.projectId ?? null,
        clientId: data.clientId ?? null,
      },
    });
    await notifyMeeting(tx, ctx, "tasks.meeting.invited", invited, {
      meetingId: id,
      title: data.title,
      startsAt,
    });
  });
  return { id };
}

/** A meeting with its participants, for its drawer. NotFound when the reader may not see it. */
export async function getMeeting(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof meetingIdSchema>,
): Promise<Meeting> {
  authorize(ctx, WORK);
  const { id } = meetingIdSchema.parse(input);
  const row = await selectMeeting(db, id);
  if (!row) throw new NotFound();
  const participants = await selectParticipants(db, [id]);
  if (!canSeeMeeting(ctx, row, participants)) throw new NotFound();
  const staff = await listStaff(db, ctx, { permission: WORK });
  const names = new Map(staff.map((s) => [s.id, s.name]));
  const skips = (await selectSkips(db, [id])).get(id) ?? new Set<string>();
  return {
    id: row.id,
    version: row.version,
    title: row.title,
    description: row.description,
    location: row.location,
    guests: row.guests,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    allDay: row.allDay,
    repeat: meetingRepeatOf(row),
    status: row.status as MeetingStatus,
    organizerId: row.organizerId,
    elevatorId: row.elevatorId,
    projectId: row.projectId,
    clientId: row.clientId,
    participants: participants.map((p) => ({
      userId: p.userId,
      // A person no longer on the staff list shows without a name.
      name: names.get(p.userId) ?? "",
      answer: p.answer as MeetingAnswer,
      reminderMinutes: p.reminderMinutes,
    })),
    skips: [...skips].sort(),
    canEdit: row.status === "scheduled" && isOrganizer(ctx, row),
  };
}

/** The meeting row and all its participant rows, locked, after the organiser and version checks. */
async function lockForEdit(
  tx: DbExecutor,
  ctx: ActorContext,
  id: string,
  version: number | undefined,
): Promise<{ row: MeetingRow; participants: ParticipantRow[] }> {
  const row = await selectMeeting(tx, id, { lock: true });
  if (!row) throw new NotFound();
  const participants = await selectParticipants(tx, [id], { removed: true, lock: true });
  if (!canSeeMeeting(ctx, row, participants)) throw new NotFound();
  if (!isOrganizer(ctx, row)) throw new Forbidden(MANAGE);
  if (row.status !== "scheduled") throw new Conflict("meeting_cancelled");
  if (version !== undefined && row.version !== version) throw new Conflict("stale_meeting");
  return { row, participants };
}

/**
 * Changes a meeting (the organiser or tasks.manage). A series edited from a
 * later occurrence (`fromDay`) splits: earlier occurrences keep the old
 * details, and a new series with the new ones starts at the edit (a counted
 * series keeps its total). People added are invited, people taken off hear
 * it is cancelled, the rest hear of a change of title, time or place.
 */
export async function updateMeeting(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof updateMeetingSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, WORK);
  const data = updateMeetingSchema.parse(input);
  const by = actingUser(ctx, WORK);
  assertOneTarget(data);
  const { startsAt, endsAt } = instantsOf(data);
  assertTimes(startsAt, endsAt);
  assertRepeat(data.repeat, data.startDay);
  const at = clock(deps);
  return inTransaction(db, async (tx) => {
    const { row, participants } = await lockForEdit(tx, ctx, data.id, data.version);
    const live = participants.filter((p) => !p.removedAt);
    const organiser = row.organizerId;
    const wanted = new Set([...data.participantIds, organiser]);
    const added = [...wanted].filter((id) => !live.some((p) => p.userId === id));
    const removed = live.map((p) => p.userId).filter((id) => !wanted.has(id));
    const stayed = live.map((p) => p.userId).filter((id) => wanted.has(id));
    await assertInvitable(tx, ctx, added);

    const firstDay = CHISINAU.toWall(row.startsAt).day;
    const series = row.repeatKind !== "none";
    const fromDay = data.fromDay ?? null;
    if (series && fromDay !== null && fromDay !== firstDay) {
      if (fromDay < firstDay || !isOccurrenceDay(timesOf(row), fromDay, CHISINAU)) {
        throw new Conflict("meeting_occurrence", [{ path: "fromDay", code: "meeting_occurrence" }]);
      }
    }
    const split = series && fromDay !== null && fromDay > firstDay;
    // The new part may not start before the day it is split from, or the two parts would overlap.
    if (split && data.startDay < fromDay) {
      throw new Conflict("meeting_occurrence", [{ path: "startDay", code: "meeting_occurrence" }]);
    }
    const starting = live.find((p) => p.userId === organiser)?.reminderMinutes ?? [
      ...DEFAULT_REMINDERS,
    ];
    const fields = {
      title: data.title,
      description: data.description,
      location: data.location,
      guests: data.guests,
      startsAt,
      endsAt,
      allDay: data.allDay,
      elevatorId: data.elevatorId ?? null,
      projectId: data.projectId ?? null,
      clientId: data.clientId ?? null,
    };

    let targetId = row.id;
    let repeat: RepeatRule = data.repeat;
    if (split) {
      const earlier = seriesDays(firstDay, meetingRepeatOf(row), plusDays(fromDay, -1)).length;
      if (repeat.count !== null && repeat.count === row.repeatCount) {
        const left = repeat.count - earlier;
        repeat = left >= 2 ? { ...repeat, count: left } : NO_REPEAT;
      }
      const oldRule: RepeatRule = {
        kind: row.repeatKind as RepeatKind,
        until: plusDays(fromDay, -1),
        count: null,
      };
      await updateMeetingRow(
        tx,
        row.id,
        {
          repeatUntil: oldRule.until,
          repeatCount: null,
          lastEndsAt: seriesEnd({ ...timesOf(row), repeat: oldRule }, CHISINAU),
        },
        by,
        at,
      );
      targetId = newId(at);
      await insertMeeting(tx, {
        id: targetId,
        ...fields,
        repeatKind: repeat.kind,
        repeatUntil: repeat.until,
        repeatCount: repeat.count,
        lastEndsAt: seriesEnd({ startsAt, endsAt, repeat }, CHISINAU),
        organizerId: organiser,
        createdBy: by,
        createdAt: at,
        updatedBy: by,
        updatedAt: at,
      });
      await insertParticipants(
        tx,
        [...wanted].map((userId) => {
          const old = live.find((p) => p.userId === userId);
          return {
            meetingId: targetId,
            userId,
            answer: old?.answer ?? "pending",
            answeredAt: old?.answeredAt ?? null,
            reminderMinutes: old?.reminderMinutes ?? starting,
            addedAt: at,
          };
        }),
      );
      // Occurrences cancelled in the part that moves to the new meeting stay cancelled.
      const skipped = (await selectSkips(tx, [row.id])).get(row.id) ?? new Set<string>();
      for (const day of skipped) {
        if (day < fromDay!) continue;
        await insertSkip(tx, {
          meetingId: targetId,
          occurrenceOn: day,
          createdBy: by,
          createdAt: at,
        });
      }
    } else {
      await updateMeetingRow(
        tx,
        row.id,
        {
          ...fields,
          repeatKind: repeat.kind,
          repeatUntil: repeat.until,
          repeatCount: repeat.count,
          lastEndsAt: seriesEnd({ startsAt, endsAt, repeat }, CHISINAU),
        },
        by,
        at,
      );
      for (const userId of added) {
        const had = participants.find((p) => p.userId === userId);
        if (had) {
          await updateParticipant(tx, row.id, userId, {
            removedAt: null,
            answer: "pending",
            answeredAt: null,
            reminderMinutes: starting,
            addedAt: at,
          });
        } else {
          await insertParticipants(tx, [
            { meetingId: row.id, userId, reminderMinutes: starting, addedAt: at },
          ]);
        }
      }
      for (const userId of removed) await updateParticipant(tx, row.id, userId, { removedAt: at });
    }

    const changed =
      split ||
      data.title !== row.title ||
      startsAt.getTime() !== row.startsAt.getTime() ||
      endsAt.getTime() !== row.endsAt.getTime() ||
      (data.location ?? null) !== row.location ||
      JSON.stringify(repeat) !== JSON.stringify(meetingRepeatOf(row));
    await recordAudit(tx, ctx, {
      action: "tasks.meeting.update",
      entityType: "meeting",
      entityId: row.id,
      before: {
        title: row.title,
        description: row.description,
        guests: row.guests,
        startsAt: row.startsAt.toISOString(),
        endsAt: row.endsAt.toISOString(),
        allDay: row.allDay,
        location: row.location,
        elevatorId: row.elevatorId,
        projectId: row.projectId,
        clientId: row.clientId,
        repeat: meetingRepeatOf(row),
      },
      after: {
        title: data.title,
        description: data.description ?? null,
        guests: data.guests ?? null,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        allDay: data.allDay,
        location: data.location ?? null,
        elevatorId: fields.elevatorId,
        projectId: fields.projectId,
        clientId: fields.clientId,
        repeat,
        added,
        removed,
        ...(split ? { fromDay, newMeetingId: targetId } : {}),
      },
    });
    const notice = { meetingId: targetId, title: data.title, startsAt };
    const notMe = (ids: readonly string[]) => ids.filter((id) => id !== by);
    await notifyMeeting(tx, ctx, "tasks.meeting.invited", notMe(added), notice);
    await notifyMeeting(tx, ctx, "tasks.meeting.cancelled", notMe(removed), {
      meetingId: row.id,
      title: row.title,
      startsAt: nextStart(row, new Set(), at),
    });
    if (changed) await notifyMeeting(tx, ctx, "tasks.meeting.changed", notMe(stayed), notice);
    return { id: targetId };
  });
}

/**
 * Drags a meeting that does not repeat to another time on the calendar
 * (the organiser or tasks.manage), with the version they saw. A series is
 * changed in its form, from the occurrence.
 */
export async function moveMeeting(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof moveMeetingSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WORK);
  const data = moveMeetingSchema.parse(input);
  const by = actingUser(ctx, WORK);
  const startsAt = new Date(data.startsAt);
  const endsAt = new Date(data.endsAt);
  assertTimes(startsAt, endsAt);
  if (
    data.allDay &&
    (CHISINAU.toWall(startsAt).minute !== 0 || CHISINAU.toWall(endsAt).minute !== 0)
  ) {
    throw new Conflict("meeting_all_day_whole_days");
  }
  const at = clock(deps);
  await inTransaction(db, async (tx) => {
    const { row, participants } = await lockForEdit(tx, ctx, data.id, data.version);
    if (row.repeatKind !== "none") throw new Conflict("meeting_series_move");
    await updateMeetingRow(
      tx,
      row.id,
      { startsAt, endsAt, allDay: data.allDay, lastEndsAt: endsAt },
      by,
      at,
    );
    await recordAudit(tx, ctx, {
      action: "tasks.meeting.update",
      entityType: "meeting",
      entityId: row.id,
      before: {
        startsAt: row.startsAt.toISOString(),
        endsAt: row.endsAt.toISOString(),
        allDay: row.allDay,
      },
      after: {
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        allDay: data.allDay,
      },
    });
    const others = participants.filter((p) => !p.removedAt && p.userId !== by).map((p) => p.userId);
    await notifyMeeting(tx, ctx, "tasks.meeting.changed", others, {
      meetingId: row.id,
      title: row.title,
      startsAt,
    });
  });
}

/**
 * Cancels a whole meeting, or one occurrence of a series by its start day
 * (the organiser or tasks.manage). Participants hear it.
 */
export async function cancelMeeting(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof cancelMeetingSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WORK);
  const data = cancelMeetingSchema.parse(input);
  const by = actingUser(ctx, WORK);
  const at = clock(deps);
  await inTransaction(db, async (tx) => {
    const { row, participants } = await lockForEdit(tx, ctx, data.id, data.version);
    const others = participants.filter((p) => !p.removedAt && p.userId !== by).map((p) => p.userId);
    const day = row.repeatKind !== "none" ? (data.occurrenceOn ?? null) : null;
    let when = nextStart(row, new Set(), at);
    if (day !== null) {
      if (!isOccurrenceDay(timesOf(row), day, CHISINAU)) {
        throw new Conflict("meeting_occurrence", [
          { path: "occurrenceOn", code: "meeting_occurrence" },
        ]);
      }
      const inserted = await insertSkip(tx, {
        meetingId: row.id,
        occurrenceOn: day,
        createdBy: by,
        createdAt: at,
      });
      if (!inserted) return;
      when = CHISINAU.fromWall({ day, minute: CHISINAU.toWall(row.startsAt).minute });
      // What everyone sees changed, so the version moves on.
      await updateMeetingRow(tx, row.id, {}, by, at);
    } else {
      await updateMeetingRow(
        tx,
        row.id,
        { status: "cancelled", cancelledAt: at, cancelledBy: by },
        by,
        at,
      );
    }
    await recordAudit(tx, ctx, {
      action: "tasks.meeting.cancel",
      entityType: "meeting",
      entityId: row.id,
      before: { status: row.status },
      after: day !== null ? { occurrenceOn: day } : { status: "cancelled" },
    });
    await notifyMeeting(tx, ctx, "tasks.meeting.cancelled", others, {
      meetingId: row.id,
      title: row.title,
      startsAt: when,
    });
  });
}

/** A participant answers Going, Not going or Maybe; the organiser hears it. */
export async function answerMeeting(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof answerMeetingSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WORK);
  const data = answerMeetingSchema.parse(input);
  const me = actingUser(ctx, WORK);
  const at = clock(deps);
  await inTransaction(db, async (tx) => {
    const row = await selectMeeting(tx, data.id, { lock: true });
    if (!row) throw new NotFound();
    const mine = (await selectParticipants(tx, [row.id])).find((p) => p.userId === me);
    if (!mine) throw new NotFound();
    if (row.status !== "scheduled") throw new Conflict("meeting_cancelled");
    if (mine.answer === data.answer) return;
    await updateParticipant(tx, row.id, me, { answer: data.answer, answeredAt: at });
    await recordAudit(tx, ctx, {
      action: "tasks.meeting.answer",
      entityType: "meeting",
      entityId: row.id,
      before: { answer: mine.answer },
      after: { answer: data.answer },
    });
    if (row.organizerId === me) return;
    const staff = await listStaff(tx, ctx, { permission: WORK });
    const skips = (await selectSkips(tx, [row.id])).get(row.id) ?? new Set<string>();
    await notifyUsers(tx, ctx, {
      template: "tasks.meeting.answered",
      userIds: [row.organizerId],
      data: {
        meetingId: row.id,
        title: row.title,
        startsAt: nextStart(row, skips, at).toISOString(),
        name: staff.find((s) => s.id === me)?.name || "?",
        answer: data.answer,
      },
    });
  });
}

/** A participant's own reminders before each occurrence (up to three). */
export async function setMeetingReminders(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof setMeetingRemindersSchema>,
): Promise<void> {
  authorize(ctx, WORK);
  const data = setMeetingRemindersSchema.parse(input);
  const me = actingUser(ctx, WORK);
  await inTransaction(db, async (tx) => {
    const row = await selectMeeting(tx, data.id);
    if (!row) throw new NotFound();
    const mine = (await selectParticipants(tx, [row.id], { lock: true })).find(
      (p) => p.userId === me,
    );
    if (!mine) throw new NotFound();
    if (JSON.stringify(mine.reminderMinutes) === JSON.stringify(data.minutes)) return;
    await updateParticipant(tx, row.id, me, { reminderMinutes: data.minutes });
    await recordAudit(tx, ctx, {
      action: "tasks.meeting.reminders",
      entityType: "meeting",
      entityId: row.id,
      before: { minutes: mine.reminderMinutes },
      after: { minutes: data.minutes },
    });
  });
}

export interface Busy {
  userId: string;
  start: Date;
  end: Date;
}

/** A meeting row's occurrences in a range (cancelled ones left out). */
export function occurrencesOf(
  row: MeetingRow,
  skips: ReadonlySet<string> | undefined,
  range: { from: Date; to: Date },
): Occurrence[] {
  return expandOccurrences({ ...timesOf(row), skips: skips ?? new Set() }, range, CHISINAU);
}

/**
 * Who of these people already has a meeting at this time (the meeting
 * form's warning): who and when only, never what the meeting is. Someone
 * who answered Not going is free.
 */
export async function findBusy(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof findBusySchema>,
): Promise<Busy[]> {
  authorize(ctx, WORK);
  const data = findBusySchema.parse(input);
  const span = { start: new Date(data.startsAt), end: new Date(data.endsAt) };
  if (span.end <= span.start || data.participantIds.length === 0) return [];
  const people = new Set(data.participantIds);
  const rows = (
    await selectMeetingsInRange(
      db,
      { from: span.start, to: span.end },
      { userIds: [...people], limit: 500 },
    )
  ).filter((r) => r.id !== data.meetingId);
  const ids = rows.map((r) => r.id);
  const participants = await selectParticipants(db, ids);
  const skips = await selectSkips(db, ids);
  const out: Busy[] = [];
  for (const r of rows) {
    const busy = occurrencesOf(r, skips.get(r.id), { from: span.start, to: span.end }).filter((o) =>
      overlaps(o, span),
    );
    const who = participants.filter(
      (p) => p.meetingId === r.id && people.has(p.userId) && p.answer !== "not_going",
    );
    for (const o of busy)
      for (const p of who) out.push({ userId: p.userId, start: o.start, end: o.end });
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime());
}
