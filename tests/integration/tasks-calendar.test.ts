import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  answerMeeting,
  cancelMeeting,
  createCalendarLink,
  createMeeting,
  createTask,
  findBusy,
  getMeeting,
  getMyCalendarLink,
  getTask,
  listCalendar,
  moveMeeting,
  readCalendarFeed,
  rescheduleTask,
  sendCalendarReminders,
  setMeetingReminders,
  stopCalendarLink,
  updateMeeting,
  updateTask,
} from "../../src/modules/tasks";
import type { PermissionCode, UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Conflict, Forbidden, NotFound } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * The Tasks calendar (ADR-099): meetings with participants, repeats and
 * answers; who sees what (colleagues as busy time, Max 2026-12-29); the
 * reminder job; and moving tasks that have a due time.
 */
describeWithDb("tasks calendar", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let ana: UserActor; // organiser
  let ion: UserActor;
  let vera: UserActor;
  let outsider: UserActor;
  let admin: UserActor;

  // 10:00 Chisinau on Monday 4 January 2027 (UTC+2).
  const monday = new Date("2027-01-04T08:00:00Z");
  const at = (d: Date) => ({ now: () => d });

  const actor = (userId: string, role: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role,
    permissions: new Set(perms),
    requestId: newId(),
  });
  const staff = async (role: string) => actor(await createUser(db, { role }), role, ["tasks.work"]);
  const bells = async (userId: string, template: string) =>
    (
      await db.execute<{ data: Record<string, unknown> }>(
        sql`SELECT data FROM notifications.notification
             WHERE user_id = ${userId} AND template = ${template} ORDER BY created_at, id`,
      )
    ).rows.map((r) => r.data);
  const audits = async (entityId: string) =>
    (
      await db.execute<{ action: string }>(
        sql`SELECT action FROM audit.audit_log WHERE entity_id = ${entityId} ORDER BY occurred_at, id`,
      )
    ).rows.map((r) => r.action);
  const range = (from: string, to: string) => ({
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
  });
  const january = () => range("2027-01-04T00:00:00+02:00", "2027-01-11T00:00:00+02:00");
  const planning = (over: Record<string, unknown> = {}) => ({
    title: "Planning",
    startDay: "2027-01-05",
    startTime: "09:00",
    endDay: "2027-01-05",
    endTime: "10:00",
    location: "Office, room 2",
    participantIds: [ion.userId, vera.userId],
    ...over,
  });
  const meetingDays = (items: Awaited<ReturnType<typeof listCalendar>>, ids: string[]) =>
    items.flatMap((i) =>
      i.kind === "meeting" && ids.includes(i.id)
        ? [`${i.occurrenceOn} ${i.start.toISOString().slice(11, 16)}`]
        : [],
    );

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    ana = await staff("accounting");
    ion = await staff("technician");
    vera = await staff("technician");
    outsider = await staff("technician");
    const adminId = await createUser(db, { role: "global_admin" });
    admin = actor(adminId, "global_admin", ["tasks.work", "tasks.manage"]);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  describe("meetings", () => {
    it("plans a meeting: the others are invited by bell, the organiser is going, audited", async () => {
      const { id } = await createMeeting(db, ana, planning(), at(monday));
      const m = await getMeeting(db, ana, { id });
      expect(m.startsAt.toISOString()).toBe("2027-01-05T07:00:00.000Z");
      expect(
        m.participants.map((p) => [p.userId, p.answer, p.reminderMinutes.join()]).sort(),
      ).toEqual(
        [
          [ana.userId, "going", "15"],
          [ion.userId, "pending", "15"],
          [vera.userId, "pending", "15"],
        ].sort(),
      );
      expect(m.canEdit).toBe(true);
      expect((await bells(ion.userId, "tasks.meeting.invited")).at(-1)).toMatchObject({
        meetingId: id,
        title: "Planning",
      });
      expect(await bells(ana.userId, "tasks.meeting.invited")).toEqual([]);
      expect(await audits(id)).toEqual(["tasks.meeting.create"]);
    });

    it("shows a meeting to its participants and Global Admin, NotFound to anyone else", async () => {
      const { id } = await createMeeting(db, ana, planning({ title: "Salary talk" }), at(monday));
      expect((await getMeeting(db, ion, { id })).canEdit).toBe(false);
      expect((await getMeeting(db, admin, { id })).canEdit).toBe(true);
      await expect(getMeeting(db, outsider, { id })).rejects.toBeInstanceOf(NotFound);
    });

    it("shows a colleague's meetings as busy time without titles, in full to Global Admin", async () => {
      await createMeeting(
        db,
        ion,
        planning({
          title: "Private",
          startDay: "2027-01-07",
          endDay: "2027-01-07",
          participantIds: [],
        }),
        at(monday),
      );
      const seen = await listCalendar(db, outsider, { ...january(), people: [ion.userId] });
      expect(seen.filter((i) => i.kind === "busy").length).toBeGreaterThan(0);
      expect(JSON.stringify(seen)).not.toContain("Private");
      expect(seen.some((i) => i.kind === "meeting")).toBe(false);
      const full = await listCalendar(db, admin, { ...january(), people: [ion.userId] });
      expect(full.some((i) => i.kind === "meeting" && i.title === "Private")).toBe(true);
      // Without picking anyone, a person sees only their own items.
      expect(await listCalendar(db, outsider, january())).toEqual([]);
    });

    it("refuses an end before the start, two targets, and a deactivated participant", async () => {
      await expect(
        createMeeting(db, ana, planning({ endTime: "08:00" }), at(monday)),
      ).rejects.toBeInstanceOf(Conflict);
      await expect(
        createMeeting(db, ana, planning({ elevatorId: newId(), projectId: newId() }), at(monday)),
      ).rejects.toBeInstanceOf(Conflict);
      const gone = await createUser(db, { role: "technician", deactivatedAt: new Date() });
      await expect(
        createMeeting(db, ana, planning({ participantIds: [gone] }), at(monday)),
      ).rejects.toBeInstanceOf(Conflict);
    });

    it("records an answer and tells the organiser; only participants answer", async () => {
      const { id } = await createMeeting(db, ana, planning(), at(monday));
      await answerMeeting(db, ion, { id, answer: "not_going" }, at(monday));
      expect((await bells(ana.userId, "tasks.meeting.answered")).at(-1)).toMatchObject({
        meetingId: id,
        answer: "not_going",
      });
      await expect(
        answerMeeting(db, outsider, { id, answer: "going" }, at(monday)),
      ).rejects.toBeInstanceOf(NotFound);
      expect(await audits(id)).toContain("tasks.meeting.answer");
    });

    it("changes time and people: the added are invited, the removed told, the rest told of the change", async () => {
      const { id } = await createMeeting(db, ana, planning(), at(monday));
      const v = (await getMeeting(db, ana, { id })).version;
      await updateMeeting(
        db,
        ana,
        {
          id,
          version: v,
          ...planning({
            startTime: "11:00",
            endTime: "12:00",
            participantIds: [ion.userId, outsider.userId],
          }),
        },
        at(monday),
      );
      expect((await bells(outsider.userId, "tasks.meeting.invited")).at(-1)).toMatchObject({
        meetingId: id,
      });
      expect((await bells(vera.userId, "tasks.meeting.cancelled")).at(-1)).toMatchObject({
        meetingId: id,
      });
      expect((await bells(ion.userId, "tasks.meeting.changed")).at(-1)).toMatchObject({
        meetingId: id,
        startsAt: "2027-01-05T09:00:00.000Z",
      });
      await expect(getMeeting(db, vera, { id })).rejects.toBeInstanceOf(NotFound);
      // Only the organiser (or tasks.manage) changes it, and only from the version they saw.
      await expect(
        updateMeeting(db, ion, { id, version: v + 1, ...planning() }, at(monday)),
      ).rejects.toBeInstanceOf(Forbidden);
      await expect(
        updateMeeting(db, ana, { id, version: v, ...planning() }, at(monday)),
      ).rejects.toBeInstanceOf(Conflict);
    });

    it("splits a weekly series edited from a later occurrence", async () => {
      const { id } = await createMeeting(
        db,
        ana,
        planning({
          startDay: "2027-01-04",
          endDay: "2027-01-04",
          repeat: { kind: "weekly", count: 4 },
        }),
        at(monday),
      );
      const v = (await getMeeting(db, ana, { id })).version;
      const { id: later } = await updateMeeting(
        db,
        ana,
        {
          id,
          version: v,
          fromDay: "2027-01-18",
          ...planning({
            startDay: "2027-01-18",
            endDay: "2027-01-18",
            startTime: "14:00",
            endTime: "15:00",
            repeat: { kind: "weekly", count: 4 },
          }),
        },
        at(monday),
      );
      expect(later).not.toBe(id);
      const items = await listCalendar(
        db,
        ana,
        range("2027-01-01T00:00:00+02:00", "2027-02-28T00:00:00+02:00"),
      );
      // The series keeps its four meetings in all: two before the split, two after.
      expect(meetingDays(items, [id, later])).toEqual([
        "2027-01-04 07:00",
        "2027-01-11 07:00",
        "2027-01-18 12:00",
        "2027-01-25 12:00",
      ]);
    });

    it("keeps cancelled occurrences cancelled when a series is split, and refuses an overlapping split", async () => {
      const { id } = await createMeeting(
        db,
        ana,
        planning({
          startDay: "2027-03-01",
          endDay: "2027-03-01",
          repeat: { kind: "weekly", count: 5 },
        }),
        at(monday),
      );
      await cancelMeeting(db, ana, { id, occurrenceOn: "2027-03-22" }, at(monday));
      const v = (await getMeeting(db, ana, { id })).version;
      const edit = (startDay: string) => ({
        id,
        version: v,
        fromDay: "2027-03-15",
        ...planning({ startDay, endDay: startDay, repeat: { kind: "weekly", count: 5 } }),
      });
      // The new part may not start before the day it is split from.
      await expect(updateMeeting(db, ana, edit("2027-03-08"), at(monday))).rejects.toBeInstanceOf(
        Conflict,
      );
      const { id: later } = await updateMeeting(db, ana, edit("2027-03-15"), at(monday));
      const march = range("2027-03-01T00:00:00+02:00", "2027-04-05T00:00:00+02:00");
      expect(
        meetingDays(await listCalendar(db, ana, march), [id, later]).map((d) => d.slice(0, 10)),
      ).toEqual(["2027-03-01", "2027-03-08", "2027-03-15", "2027-03-29"]);
    });

    it("shows no busy time for a colleague who is not going", async () => {
      const { id } = await createMeeting(
        db,
        ana,
        planning({
          title: "Skipped by Ion",
          startDay: "2027-01-08",
          endDay: "2027-01-08",
          participantIds: [ion.userId],
        }),
        at(monday),
      );
      const busyOfIon = async () =>
        (await listCalendar(db, outsider, { ...january(), people: [ion.userId] })).filter(
          (i) =>
            i.kind === "busy" &&
            i.userId === ion.userId &&
            i.start.toISOString().startsWith("2027-01-08"),
        ).length;
      expect(await busyOfIon()).toBe(1);
      await answerMeeting(db, ion, { id, answer: "not_going" }, at(monday));
      expect(await busyOfIon()).toBe(0);
    });

    it("cancels one occurrence of a series, then the whole meeting", async () => {
      const { id } = await createMeeting(
        db,
        ana,
        planning({
          startDay: "2027-02-01",
          endDay: "2027-02-01",
          repeat: { kind: "weekly", until: "2027-02-22" },
        }),
        at(monday),
      );
      const feb = range("2027-02-01T00:00:00+02:00", "2027-03-01T00:00:00+02:00");
      await cancelMeeting(db, ana, { id, occurrenceOn: "2027-02-08" }, at(monday));
      expect((await bells(ion.userId, "tasks.meeting.cancelled")).at(-1)).toMatchObject({
        meetingId: id,
        startsAt: "2027-02-08T07:00:00.000Z",
      });
      expect(meetingDays(await listCalendar(db, ana, feb), [id])).toEqual([
        "2027-02-01 07:00",
        "2027-02-15 07:00",
        "2027-02-22 07:00",
      ]);
      await expect(
        cancelMeeting(db, ana, { id, occurrenceOn: "2027-02-09" }, at(monday)),
      ).rejects.toBeInstanceOf(Conflict);
      await cancelMeeting(db, ana, { id }, at(monday));
      expect(meetingDays(await listCalendar(db, ana, feb), [id])).toEqual([]);
      await expect(cancelMeeting(db, ana, { id }, at(monday))).rejects.toBeInstanceOf(Conflict);
      expect(await audits(id)).toEqual([
        "tasks.meeting.create",
        "tasks.meeting.cancel",
        "tasks.meeting.cancel",
      ]);
    });

    it("moves a single meeting by drag, but not a series", async () => {
      const { id } = await createMeeting(
        db,
        ana,
        planning({ startDay: "2027-03-01", endDay: "2027-03-01" }),
        at(monday),
      );
      const v = (await getMeeting(db, ana, { id })).version;
      await moveMeeting(
        db,
        ana,
        {
          id,
          version: v,
          startsAt: "2027-03-02T08:00:00.000Z",
          endsAt: "2027-03-02T09:00:00.000Z",
        },
        at(monday),
      );
      expect((await getMeeting(db, ana, { id })).startsAt.toISOString()).toBe(
        "2027-03-02T08:00:00.000Z",
      );
      const series = await createMeeting(
        db,
        ana,
        planning({
          startDay: "2027-03-01",
          endDay: "2027-03-01",
          repeat: { kind: "daily", count: 3 },
        }),
        at(monday),
      );
      const sv = (await getMeeting(db, ana, { id: series.id })).version;
      await expect(
        moveMeeting(
          db,
          ana,
          {
            id: series.id,
            version: sv,
            startsAt: "2027-03-02T08:00:00.000Z",
            endsAt: "2027-03-02T09:00:00.000Z",
          },
          at(monday),
        ),
      ).rejects.toBeInstanceOf(Conflict);
    });

    it("warns who is busy at a time, without saying with what", async () => {
      const busy = await findBusy(db, outsider, {
        participantIds: [ion.userId, outsider.userId],
        startsAt: "2027-01-07T07:30:00.000Z",
        endsAt: "2027-01-07T08:30:00.000Z",
      });
      expect(busy.map((b) => b.userId)).toEqual([ion.userId]);
      expect(Object.keys(busy[0]!).sort()).toEqual(["end", "start", "userId"]);
    });
  });

  describe("reminders", () => {
    it("sends each reminder once at its time, and none to someone not going", async () => {
      const { id } = await createMeeting(
        db,
        ana,
        planning({
          title: "Reminded",
          startDay: "2027-04-05",
          endDay: "2027-04-05",
          reminders: [15, 1440],
        }),
        at(monday),
      );
      await answerMeeting(db, vera, { id, answer: "not_going" }, at(monday));
      await setMeetingReminders(db, ion, { id, minutes: [5] });
      const count = async (userId: string) =>
        (await bells(userId, "tasks.meeting.reminder")).filter((d) => d.meetingId === id).length;
      // 09:00 on 5 April 2027 is 06:00 UTC (summer time).
      await sendCalendarReminders(db, at(new Date("2027-04-04T05:59:00Z")));
      expect(await count(ana.userId)).toBe(0);
      await sendCalendarReminders(db, at(new Date("2027-04-04T06:00:00Z")));
      await sendCalendarReminders(db, at(new Date("2027-04-04T06:01:00Z")));
      expect(await count(ana.userId)).toBe(1);
      await sendCalendarReminders(db, at(new Date("2027-04-05T05:45:00Z")));
      expect(await count(ana.userId)).toBe(2);
      expect(await count(ion.userId)).toBe(0);
      await sendCalendarReminders(db, at(new Date("2027-04-05T05:55:00Z")));
      expect(await count(ion.userId)).toBe(1);
      expect(await count(vera.userId)).toBe(0);
    });

    it("keeps a weekly 09:00 meeting at 09:00 Chisinau across the March change, skipping a cancelled week", async () => {
      const { id } = await createMeeting(
        db,
        ana,
        planning({
          title: "Weekly",
          startDay: "2027-03-22",
          endDay: "2027-03-22",
          participantIds: [],
          repeat: { kind: "weekly", count: 3 },
        }),
        at(monday),
      );
      await cancelMeeting(db, ana, { id, occurrenceOn: "2027-04-05" }, at(monday));
      const sentFor = async () =>
        (
          await db.execute<{ occurrence_at: Date }>(
            sql`SELECT occurrence_at FROM tasks.reminder_sent
                 WHERE item_id = ${id} ORDER BY occurrence_at`,
          )
        ).rows.map((r) => new Date(r.occurrence_at).toISOString());
      await sendCalendarReminders(db, at(new Date("2027-03-22T06:45:00Z"))); // 08:45, UTC+2
      await sendCalendarReminders(db, at(new Date("2027-03-29T05:45:00Z"))); // 08:45, UTC+3
      await sendCalendarReminders(db, at(new Date("2027-04-05T05:45:00Z"))); // cancelled
      expect(await sentFor()).toEqual(["2027-03-22T07:00:00.000Z", "2027-03-29T06:00:00.000Z"]);
    });

    it("rings the assignee before a timed task; only the giver moves it", async () => {
      const { id } = await createTask(
        db,
        ana,
        {
          title: "Call the bank",
          assigneeId: ion.userId,
          dueOn: "2027-01-06",
          dueTime: "14:30",
          remindBefore: [30],
        },
        at(monday),
      );
      await sendCalendarReminders(db, at(new Date("2027-01-06T12:00:00Z"))); // 14:00 Chisinau
      expect(
        (await bells(ion.userId, "tasks.task.reminder")).filter((d) => d.taskId === id),
      ).toHaveLength(1);
      const t = await getTask(db, ana, { id });
      await expect(
        rescheduleTask(db, ion, { id, version: t.version, dueOn: "2027-01-07", dueTime: "10:00" }),
      ).rejects.toBeInstanceOf(Forbidden);
      await rescheduleTask(db, ana, {
        id,
        version: t.version,
        dueOn: "2027-01-07",
        dueTime: "10:00",
      });
      const moved = await getTask(db, ana, { id });
      expect([moved.dueOn, moved.dueMinute, moved.remindBefore]).toEqual(["2027-01-07", 600, [30]]);
      // Moved to a whole day, the reminders go: they need a time.
      await rescheduleTask(db, ana, {
        id,
        version: moved.version,
        dueOn: "2027-01-08",
        dueTime: null,
      });
      const allDay = await getTask(db, ana, { id });
      expect([allDay.dueMinute, allDay.remindBefore]).toEqual([null, []]);
      const items = await listCalendar(db, ion, january());
      expect(items.find((i) => i.kind === "task" && i.id === id)).toMatchObject({
        dueOn: "2027-01-08",
        start: null,
        canMove: false,
      });
      expect(await audits(id)).toContain("tasks.task.update");
    });

    it("refuses a due time without a day, and reminders without a time", async () => {
      await expect(
        createTask(db, ana, { title: "x", assigneeId: ion.userId, dueTime: "10:00" }),
      ).rejects.toThrow();
      const { id } = await createTask(db, ana, {
        title: "y",
        assigneeId: ion.userId,
        dueOn: "2027-01-06",
      });
      const t = await getTask(db, ana, { id });
      await expect(
        updateTask(db, ana, {
          id,
          version: t.version,
          title: "y",
          dueOn: "2027-01-06",
          remindBefore: [15],
        }),
      ).rejects.toThrow();
    });
  });

  describe("database checks", () => {
    it("refuses a bad reminder value and editing a sent reminder", async () => {
      const { id } = await createMeeting(db, ana, planning(), at(monday));
      await expect(
        db.execute(sql`UPDATE tasks.meeting_participant SET reminder_minutes = '{7}'
                        WHERE meeting_id = ${id}`),
      ).rejects.toThrow();
      const grants = await db.execute<{ privilege_type: string }>(
        sql`SELECT privilege_type FROM information_schema.role_table_grants
             WHERE grantee = 'lift_app' AND table_schema = 'tasks' AND table_name = 'reminder_sent'`,
      );
      expect(grants.rows.map((r) => r.privilege_type).sort()).toEqual(["INSERT", "SELECT"]);
    });
  });

  describe("private calendar link (Max 2026-12-29: one way)", () => {
    const feedAudits = async (userId: string) =>
      (
        await db.execute<{ action: string; before: unknown; after: unknown }>(
          sql`SELECT action, before, after FROM audit.audit_log
               WHERE action LIKE 'tasks.calendar_link.%' AND actor_id = ${userId}
               ORDER BY occurred_at, id`,
        )
      ).rows;

    it("keeps only the secret's hash and gives the owner's own items, without descriptions", async () => {
      const me = await staff("technician");
      const boss = await staff("accounting");
      const other = await staff("technician");
      const mine = await createMeeting(
        db,
        boss,
        planning({
          title: "Feed planning",
          participantIds: [me.userId],
          description: "Salary notes",
        }),
        at(monday),
      );
      const declined = await createMeeting(
        db,
        boss,
        planning({ title: "Declined one", participantIds: [me.userId] }),
        at(monday),
      );
      await answerMeeting(db, me, { id: declined.id, answer: "not_going" }, at(monday));
      await createMeeting(
        db,
        boss,
        planning({ title: "Not mine", participantIds: [other.userId] }),
        at(monday),
      );
      await createTask(
        db,
        boss,
        { title: "Feed task", assigneeId: me.userId, dueOn: "2027-01-06" },
        at(monday),
      );
      await createTask(
        db,
        boss,
        { title: "Feed timed", assigneeId: me.userId, dueOn: "2027-01-07", dueTime: "14:30" },
        at(monday),
      );

      expect(await getMyCalendarLink(db, me)).toEqual({
        active: false,
        createdAt: null,
        lastReadAt: null,
      });
      const { token } = await createCalendarLink(db, me, at(monday));
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      const stored = await db.execute(
        sql`SELECT * FROM tasks.calendar_feed WHERE user_id = ${me.userId}`,
      );
      expect(stored.rows).toHaveLength(1);
      expect(JSON.stringify(stored.rows)).not.toContain(token);
      expect(JSON.stringify(await feedAudits(me.userId))).not.toContain(token);

      const ics = (await readCalendarFeed(db, { token, name: "CRM" }, at(monday)))!;
      expect(ics).toContain(`UID:m-${mine.id}-2027-01-05@lift.md`);
      expect(ics).toContain("SUMMARY:Feed planning");
      expect(ics).toContain("DTSTART:20270105T070000Z");
      expect(ics).toContain("STATUS:TENTATIVE");
      expect(ics).toContain("SUMMARY:Feed task");
      expect(ics).toContain("DTSTART;VALUE=DATE:20270106");
      expect(ics).toContain("DTSTART:20270107T123000Z");
      for (const hidden of ["Declined one", "Not mine", "Salary notes"]) {
        expect(ics).not.toContain(hidden);
      }
      expect((await getMyCalendarLink(db, me)).lastReadAt).toEqual(monday);
    });

    it("answers nothing for a wrong, replaced or stopped link, or a deactivated owner", async () => {
      const me = await staff("technician");
      const first = (await createCalendarLink(db, me, at(monday))).token;
      const wrong = `${first.slice(0, -1)}${first.endsWith("A") ? "B" : "A"}`;
      expect(await readCalendarFeed(db, { token: wrong, name: "x" }, at(monday))).toBeNull();
      expect(await readCalendarFeed(db, { token: "abc", name: "x" }, at(monday))).toBeNull();

      const second = (await createCalendarLink(db, me, at(monday))).token;
      expect(await readCalendarFeed(db, { token: first, name: "x" }, at(monday))).toBeNull();
      expect(await readCalendarFeed(db, { token: second, name: "x" }, at(monday))).toContain(
        "BEGIN:VCALENDAR",
      );

      await stopCalendarLink(db, me, at(monday));
      await stopCalendarLink(db, me, at(monday));
      expect(await readCalendarFeed(db, { token: second, name: "x" }, at(monday))).toBeNull();
      expect((await getMyCalendarLink(db, me)).active).toBe(false);
      expect((await feedAudits(me.userId)).map((a) => a.action)).toEqual([
        "tasks.calendar_link.create",
        "tasks.calendar_link.create",
        "tasks.calendar_link.stop",
      ]);

      const third = (await createCalendarLink(db, me, at(monday))).token;
      await db.execute(
        sql`UPDATE identity."user" SET deactivated_at = now() WHERE id = ${me.userId}`,
      );
      expect(await readCalendarFeed(db, { token: third, name: "x" }, at(monday))).toBeNull();
    });

    it("needs tasks.work to make, see or stop a link", async () => {
      const none = actor(await createUser(db, { role: "technician" }), "technician", []);
      await expect(createCalendarLink(db, none)).rejects.toBeInstanceOf(Forbidden);
      await expect(getMyCalendarLink(db, none)).rejects.toBeInstanceOf(Forbidden);
      await expect(stopCalendarLink(db, none)).rejects.toBeInstanceOf(Forbidden);
    });
  });
});
