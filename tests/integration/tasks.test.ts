import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import {
  createTask,
  getTask,
  listLinkedTasks,
  listTasks,
  setTaskStatus,
  updateTask,
} from "../../src/modules/tasks";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Conflict, Forbidden, NotFound } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * General tasks from the CRM (ADR-076): who may give, see, close, cancel
 * and edit a task; every change is audited and the right person hears.
 */
describeWithDb("general tasks", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let giver: UserActor;
  let taker: UserActor;
  let other: UserActor;
  const liftId = newId();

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
  const bell = async (userId: string) =>
    (
      await db.execute<{ template: string }>(
        sql`SELECT template FROM notifications.notification WHERE user_id = ${userId}`,
      )
    ).rows.map((r) => r.template);

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    admin = actor(await createUser(db, { role: "global_admin" }), "global_admin", PERMISSION_CODES);
    giver = await staff("accounting");
    taker = await staff("technician");
    other = await staff("technician");
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("gives a task, tells the taker, and only giver, taker and Global Admin see it", async () => {
    const { id } = await createTask(db, giver, {
      title: "  Sunați clientul  ",
      description: "despre contract",
      assigneeId: taker.userId,
      dueOn: "2026-12-20",
    });
    // A lift comes on a task only from Telegram (its report); set it here for the lift card.
    await db.execute(sql`UPDATE tasks.task SET elevator_id = ${liftId} WHERE id = ${id}`);
    expect(await getTask(db, taker, { id })).toMatchObject({
      title: "Sunați clientul",
      status: "open",
      source: "crm",
      dueOn: "2026-12-20",
    });
    expect(await audits(id)).toEqual(["tasks.task.create"]);
    expect(await bell(taker.userId)).toEqual(["tasks.task.assigned"]);
    await expect(getTask(db, other, { id })).rejects.toBeInstanceOf(NotFound);
    expect(await getTask(db, admin, { id })).toBeTruthy();
    expect((await listTasks(db, giver, { side: "given" })).map((t) => t.id)).toEqual([id]);
    expect((await listTasks(db, taker, { side: "mine" })).map((t) => t.id)).toEqual([id]);
    expect(await listTasks(db, other, { side: "mine" })).toHaveLength(0);
    expect(await listLinkedTasks(db, other, { elevatorId: liftId })).toHaveLength(0);
    expect(await listLinkedTasks(db, taker, { elevatorId: liftId })).toHaveLength(1);
    await expect(listTasks(db, giver, { side: "all" })).rejects.toBeInstanceOf(Forbidden);
  });

  it("refuses a task for someone who can't work on tasks, and anyone without tasks.work", async () => {
    await expect(createTask(db, giver, { title: "x", assigneeId: newId() })).rejects.toBeInstanceOf(
      Conflict,
    );
    const noRights = actor(giver.userId, "accounting", []);
    await expect(
      createTask(db, noRights, { title: "x", assigneeId: taker.userId }),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  it("lets the taker close it, tells the giver, and keeps cancel for the giver", async () => {
    const { id } = await createTask(db, giver, {
      title: "Verificați ușa",
      assigneeId: taker.userId,
    });
    await expect(setTaskStatus(db, other, { id, status: "done" })).rejects.toBeInstanceOf(NotFound);
    await expect(setTaskStatus(db, taker, { id, status: "cancelled" })).rejects.toBeInstanceOf(
      Forbidden,
    );
    const done = await setTaskStatus(db, taker, { id, status: "done" });
    expect(done).toMatchObject({ changed: true, task: { status: "done", doneBy: taker.userId } });
    expect(await bell(giver.userId)).toContain("tasks.task.done");
    expect((await setTaskStatus(db, taker, { id, status: "done" })).changed).toBe(false);
    // Edits wait until it is open again.
    await expect(
      updateTask(db, giver, { id, version: done.task.version, title: "Altceva" }),
    ).rejects.toBeInstanceOf(Conflict);
    const reopened = await setTaskStatus(db, taker, { id, status: "open" });
    expect(reopened.task).toMatchObject({ status: "open", doneAt: null, doneBy: null });
    await setTaskStatus(db, giver, { id, status: "cancelled" });
    // A cancelled task comes back only through its giver.
    await expect(setTaskStatus(db, taker, { id, status: "done" })).rejects.toBeInstanceOf(Conflict);
    expect((await setTaskStatus(db, giver, { id, status: "open" })).task.status).toBe("open");
    expect(await audits(id)).toEqual([
      "tasks.task.create",
      "tasks.task.status",
      "tasks.task.status",
      "tasks.task.status",
      "tasks.task.status",
    ]);
  });

  it("edits only by the giver or Global Admin, with the version they saw", async () => {
    const { id } = await createTask(db, giver, {
      title: "Comandați piesa",
      assigneeId: taker.userId,
    });
    const task = await getTask(db, giver, { id });
    await expect(
      updateTask(db, taker, { id, version: task.version, title: "Nu" }),
    ).rejects.toBeInstanceOf(Forbidden);
    await updateTask(db, giver, { id, version: task.version, title: "Comandați contactorul" });
    await expect(
      updateTask(db, giver, { id, version: task.version, title: "Vechi" }),
    ).rejects.toBeInstanceOf(Conflict);
    const fresh = await getTask(db, admin, { id });
    await updateTask(db, admin, {
      id,
      version: fresh.version,
      title: "De la admin",
      dueOn: "2026-12-31",
    });
    expect(await getTask(db, taker, { id })).toMatchObject({
      title: "De la admin",
      dueOn: "2026-12-31",
    });
    expect(await audits(id)).toEqual([
      "tasks.task.create",
      "tasks.task.update",
      "tasks.task.update",
    ]);
  });

  it("links a new task to a lift or a project, never both, and edits or clears the link", async () => {
    const projectId = newId();
    const { id } = await createTask(db, giver, {
      title: "Verificați liftul",
      assigneeId: taker.userId,
      elevatorId: liftId,
    });
    expect(await getTask(db, taker, { id })).toMatchObject({ elevatorId: liftId, projectId: null });
    expect(await listLinkedTasks(db, taker, { elevatorId: liftId })).toEqual(
      expect.arrayContaining([expect.objectContaining({ id })]),
    );
    await expect(
      createTask(db, giver, {
        title: "Both",
        assigneeId: taker.userId,
        elevatorId: liftId,
        projectId,
      }),
    ).rejects.toMatchObject({ code: "task_one_target" });

    // An edit that leaves the link out keeps it.
    let task = await getTask(db, giver, { id });
    await updateTask(db, giver, { id, version: task.version, title: "Verificați liftul azi" });
    expect(await getTask(db, giver, { id })).toMatchObject({ elevatorId: liftId });
    // Moving it to a project clears the lift; null clears the link.
    task = await getTask(db, giver, { id });
    await updateTask(db, giver, {
      id,
      version: task.version,
      title: task.title,
      elevatorId: null,
      projectId,
    });
    expect(await getTask(db, giver, { id })).toMatchObject({ elevatorId: null, projectId });
    task = await getTask(db, giver, { id });
    await expect(
      updateTask(db, giver, {
        id,
        version: task.version,
        title: task.title,
        elevatorId: liftId,
        projectId,
      }),
    ).rejects.toMatchObject({ code: "task_one_target" });
    await updateTask(db, giver, { id, version: task.version, title: task.title, projectId: null });
    expect(await getTask(db, giver, { id })).toMatchObject({ elevatorId: null, projectId: null });
    const changes = (
      await db.execute<{ after: Record<string, unknown> }>(
        sql`SELECT after FROM audit.audit_log WHERE entity_id = ${id} ORDER BY occurred_at, id`,
      )
    ).rows.map((r) => r.after);
    expect(changes[0]).toMatchObject({ elevatorId: liftId, projectId: null });
    expect(changes.at(-2)).toMatchObject({ elevatorId: null, projectId });
    expect(changes.at(-1)).toMatchObject({ elevatorId: null, projectId: null });
  });

  it("gives no bell for a task given to oneself", async () => {
    const before = (await bell(giver.userId)).length;
    await createTask(db, giver, { title: "Notă pentru mine", assigneeId: giver.userId });
    expect(await bell(giver.userId)).toHaveLength(before);
  });
});
