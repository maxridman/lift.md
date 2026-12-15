import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import {
  addTaskNote,
  createTask,
  describeTaskExtras,
  getTask,
  listTaskNotes,
  sendDueReminders,
  setTaskReminder,
  setTaskStatus,
  stopTaskReminder,
  updateTask,
} from "../../src/modules/tasks";
import type { PermissionCode, UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden, NotFound } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * Task priority, notes and reminders (CRM revision 2 PR F, ADR-083): who may
 * write them, the bell every N hours between 08:00 and 20:00 Chisinau, and
 * reminders ending when the task closes or someone stops them.
 */
describeWithDb("task priority, notes and reminders", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let giver: UserActor;
  let taker: UserActor;
  let other: UserActor;
  // 10:00 Chisinau (UTC+2 in December).
  const morning = new Date("2026-12-15T08:00:00Z");
  const at = (d: Date) => ({ now: () => d });

  const actor = (userId: string, role: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role,
    permissions: new Set(perms),
    requestId: newId(),
  });
  const staff = async (role: string) => actor(await createUser(db, { role }), role, ["tasks.work"]);
  const audits = async (entityId: string) =>
    (
      await db.execute<{ action: string }>(
        sql`SELECT action FROM audit.audit_log WHERE entity_id = ${entityId} ORDER BY occurred_at, id`,
      )
    ).rows.map((r) => r.action);
  const reminderBells = async (userId: string) =>
    Number(
      (
        await db.execute<{ n: number }>(
          sql`SELECT count(*)::int AS n FROM notifications.notification
               WHERE user_id = ${userId} AND template = 'tasks.task.reminder'`,
        )
      ).rows[0]!.n,
    );

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    giver = await staff("accounting");
    taker = await staff("technician");
    other = await staff("technician");
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("gives an Urgent task and changes its priority, audited", async () => {
    const { id } = await createTask(db, giver, {
      title: "Contract renewal",
      assigneeId: taker.userId,
      priority: "urgent",
    });
    expect(await getTask(db, taker, { id })).toMatchObject({ priority: "urgent", version: 1 });
    await updateTask(db, giver, {
      id,
      version: 1,
      title: "Contract renewal",
      priority: "important",
    });
    expect(await getTask(db, taker, { id })).toMatchObject({ priority: "important", version: 2 });
    // A task without a priority is Standard.
    const plain = await createTask(db, giver, { title: "Plain", assigneeId: taker.userId });
    expect(await getTask(db, giver, plain)).toMatchObject({ priority: "standard" });
    await expect(
      db.execute(sql`UPDATE tasks.task SET priority = 'later' WHERE id = ${id}`),
    ).rejects.toThrow();
    expect(await audits(id)).toEqual(["tasks.task.create", "tasks.task.update"]);
  });

  it("keeps a running log of notes; the newest shows on the task", async () => {
    const { id } = await createTask(db, giver, {
      title: "Call the client",
      assigneeId: taker.userId,
    });
    await addTaskNote(db, taker, { taskId: id, body: "Called, no answer" }, at(morning));
    await addTaskNote(
      db,
      giver,
      { taskId: id, body: "  Try after lunch  " },
      at(new Date(morning.getTime() + 60_000)),
    );
    await expect(addTaskNote(db, other, { taskId: id, body: "Mine" })).rejects.toBeInstanceOf(
      NotFound,
    );
    await expect(listTaskNotes(db, other, { id })).rejects.toBeInstanceOf(NotFound);
    expect((await listTaskNotes(db, taker, { id })).map((n) => n.body)).toEqual([
      "Called, no answer",
      "Try after lunch",
    ]);
    const task = await getTask(db, taker, { id });
    const extras = await describeTaskExtras(db, taker, { taskIds: [task.id] });
    expect(extras.get(id)).toMatchObject({
      latestNote: { body: "Try after lunch", createdBy: giver.userId },
      notes: 2,
    });
    // Another person's task is left out.
    expect((await describeTaskExtras(db, other, { taskIds: [task.id] })).size).toBe(0);
    expect(await audits(id)).toEqual(["tasks.task.create", "tasks.task.note", "tasks.task.note"]);
  });

  it("reminds every 2 hours from 08:00 to 20:00 until the task is done", async () => {
    const { id } = await createTask(db, giver, {
      title: "Send the offer",
      assigneeId: taker.userId,
    });
    // Only the giver (or tasks.manage) reminds the person the task is given to.
    await expect(
      setTaskReminder(db, other, { taskId: id, who: "me", every: 2, unit: "hours" }),
    ).rejects.toBeInstanceOf(NotFound);
    await expect(
      setTaskReminder(db, taker, { taskId: id, who: "assignee", every: 2, unit: "hours" }),
    ).rejects.toBeInstanceOf(Forbidden);
    const first = await setTaskReminder(
      db,
      giver,
      { taskId: id, who: "assignee", every: 2, unit: "hours" },
      at(morning),
    );
    expect(first.nextAt.toISOString()).toBe("2026-12-15T10:00:00.000Z");
    // Not due yet; then due at 12:00 Chisinau.
    expect(await sendDueReminders(db, at(new Date("2026-12-15T09:00:00Z")))).toBe(0);
    expect(await sendDueReminders(db, at(new Date("2026-12-15T10:01:00Z")))).toBe(1);
    expect(await reminderBells(taker.userId)).toBe(1);
    // Ringing again at once sends nothing: the reminder moved two hours on.
    expect(await sendDueReminders(db, at(new Date("2026-12-15T10:02:00Z")))).toBe(0);
    // After 20:00 Chisinau nothing rings, and a late turn waits for 08:00.
    expect(await sendDueReminders(db, at(new Date("2026-12-15T18:30:00Z")))).toBe(0);
    expect(await reminderBells(taker.userId)).toBe(1);

    // A new reminder for the same person replaces the running one.
    const second = await setTaskReminder(
      db,
      giver,
      { taskId: id, who: "assignee", every: 1, unit: "days" },
      at(morning),
    );
    const task = await getTask(db, giver, { id });
    const running = (await describeTaskExtras(db, giver, { taskIds: [task.id] })).get(
      id,
    )!.reminders;
    expect(running.map((r) => [r.id, r.everyHours])).toEqual([[second.id, 24]]);

    await setTaskStatus(db, taker, { id, status: "done" });
    expect(await sendDueReminders(db, at(new Date("2026-12-16T09:00:00Z")))).toBe(0);
    const closed = await getTask(db, giver, { id });
    expect(
      (await describeTaskExtras(db, giver, { taskIds: [closed.id] })).get(id)!.reminders,
    ).toEqual([]);
    await expect(
      setTaskReminder(db, giver, { taskId: id, who: "me", every: 2, unit: "hours" }),
    ).rejects.toMatchObject({ code: "task_closed" });
    expect(await audits(id)).toEqual([
      "tasks.task.create",
      "tasks.reminder.set",
      "tasks.reminder.set",
      "tasks.task.status",
    ]);
  });

  it("stops a reminder: its person, who set it or the giver; nobody else", async () => {
    const { id } = await createTask(db, giver, {
      title: "Check the invoice",
      assigneeId: taker.userId,
    });
    const { id: reminderId } = await setTaskReminder(
      db,
      taker,
      { taskId: id, who: "me", every: 3, unit: "hours" },
      at(morning),
    );
    await expect(stopTaskReminder(db, other, { id: reminderId })).rejects.toBeInstanceOf(NotFound);
    await stopTaskReminder(db, giver, { id: reminderId }, at(morning));
    // Stopping twice changes nothing.
    await stopTaskReminder(db, taker, { id: reminderId }, at(morning));
    expect(await sendDueReminders(db, at(new Date("2026-12-15T12:00:00Z")))).toBe(0);
    expect(await audits(id)).toEqual([
      "tasks.task.create",
      "tasks.reminder.set",
      "tasks.reminder.stop",
    ]);
  });
});
