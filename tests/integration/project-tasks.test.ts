import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { demoIdno } from "../../scripts/seed/demo-register";
import { syncCatalog } from "../../src/modules/identity";
import {
  assignTask,
  attachProjectFiles,
  commentTask,
  createProject,
  createTask,
  getBoard,
  listProjects,
  getTask,
  hideTaskComment,
  listMyTasks,
  listProjectHistory,
  listProjectFiles,
  moveTask,
  setProjectStatus,
  setTaskStatus,
  updateTask,
} from "../../src/modules/projects";
import { createBuilding, createClient } from "../../src/modules/register";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * M4 phase 2 (plan row 2): board tasks with dense positions, assignment to a
 * person or a department with bell notices, comments, files, and who may do
 * what (projects.task.write plans, projects.task.work works on own tasks).
 */
describeWithDb("project tasks", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let pm: UserActor;
  let installer: UserActor;
  let colleague: UserActor;
  let accountant: UserActor;
  let technician: string;
  let projectId: string;
  let n = 0;
  const t0 = new Date("2026-12-13T09:00:00Z");
  const deps = { now: () => t0 };
  const WORKER: PermissionCode[] = ["projects.read", "projects.task.work"];

  const actor = (userId: string, role: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role,
    permissions: new Set(perms),
    requestId: newId(),
  });
  const audit = async (id: string) =>
    (
      await db.execute<{ action: string }>(
        sql`SELECT action FROM audit.audit_log WHERE entity_id = ${id} ORDER BY occurred_at, id`,
      )
    ).rows.map((r) => r.action);
  const inbox = async (userId: string) =>
    (
      await db.execute<{ template: string; data: Record<string, string> }>(
        sql`SELECT template, data FROM notifications.notification WHERE user_id = ${userId} ORDER BY created_at, id`,
      )
    ).rows;
  const column = async (stage: string) =>
    (await getBoard(db, pm, { id: projectId }))
      .filter((t) => t.stage === stage)
      .map((t) => [t.title, t.position]);

  async function project(title: string) {
    n += 1;
    const { id: clientId } = await createClient(db, pm, {
      legalName: `Task Client ${n} SRL`,
      legalAddress: "str. Test 1, Chișinău",
      idno: demoIdno(7500 + n),
      documentLocale: "ro",
    });
    const { id: buildingId } = await createBuilding(db, pm, {
      clientId,
      type: "commercial",
      addressLine: `str. Task ${n}`,
    });
    return (await createProject(db, pm, { title, clientId, buildingId }, deps)).id;
  }

  async function upload(owner: UserActor, ownerModule = "projects") {
    const id = newId();
    await db.execute(sql`
      INSERT INTO documents.file (id, bucket, object_key, original_name, mime_type, size_bytes, sha256, owner_module, uploaded_by, upload_status, scan_status)
      VALUES (${id}, 'files', ${`${ownerModule}/${id}`}, 'photo.jpg', 'image/jpeg', 10, ${"b".repeat(64)}, ${ownerModule}, ${owner.userId}, 'verified', 'clean')`);
    return id;
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    pm = actor(await createUser(db, { role: "projects" }), "projects", PERMISSION_CODES);
    installer = actor(await createUser(db, { role: "installation" }), "installation", WORKER);
    colleague = actor(await createUser(db, { role: "installation" }), "installation", WORKER);
    accountant = actor(await createUser(db, { role: "accounting" }), "accounting", WORKER);
    technician = await createUser(db, { role: "technician" });
    projectId = await project("Board project");
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("adds tasks at the end of their column and tells the assignee, not the author", async () => {
    const { id } = await createTask(
      db,
      pm,
      {
        projectId,
        stage: "configuration",
        title: "Measure the shaft",
        assigneeId: installer.userId,
      },
      deps,
    );
    await createTask(db, pm, { projectId, stage: "configuration", title: "Pick the cabin" }, deps);
    await createTask(
      db,
      pm,
      { projectId, stage: "configuration", title: "Self", assigneeId: pm.userId },
      deps,
    );
    expect(await column("configuration")).toEqual([
      ["Measure the shaft", 0],
      ["Pick the cabin", 1],
      ["Self", 2],
    ]);
    expect(await audit(id)).toEqual(["projects.task.create"]);
    expect(await inbox(installer.userId)).toMatchObject([
      { template: "projects.task.assigned", data: { taskId: id, title: "Measure the shaft" } },
    ]);
    expect(await inbox(pm.userId)).toEqual([]);
    const outbox = await db.execute<{ event_type: string }>(
      sql`SELECT event_type FROM platform.outbox WHERE aggregate_id = ${id}`,
    );
    expect(outbox.rows.map((r) => r.event_type)).toEqual(["projects.task.assigned.v1"]);
    const history = await listProjectHistory(db, pm, { id: projectId });
    expect(history.filter((e) => e.taskId === id).map((e) => e.type)).toEqual(["task.created"]);
  });

  it("tells a department's people about a task given to the department", async () => {
    const before = (await inbox(colleague.userId)).length;
    const { id } = await createTask(
      db,
      pm,
      { projectId, stage: "installation", title: "Mount rails", departmentRole: "installation" },
      deps,
    );
    for (const user of [installer.userId, colleague.userId]) {
      expect((await inbox(user)).at(-1)).toMatchObject({
        template: "projects.task.department",
        data: { taskId: id },
      });
    }
    expect((await inbox(colleague.userId)).length).toBe(before + 1);
    expect((await inbox(accountant.userId)).length).toBe(0);
    await expect(
      createTask(db, pm, { projectId, stage: "ordering", title: "X", departmentRole: "nope" }),
    ).rejects.toMatchObject({ code: "unknown_role" });
    await expect(
      createTask(db, pm, { projectId, stage: "ordering", title: "X", assigneeId: technician }),
    ).rejects.toMatchObject({ code: "assignee_no_access" });
  });

  it("moves tasks within and across columns and keeps positions dense", async () => {
    const board = await getBoard(db, pm, { id: projectId });
    const cabin = board.find((t) => t.title === "Pick the cabin")!;
    const self = board.find((t) => t.title === "Self")!;
    await moveTask(db, pm, { id: self.id, stage: "configuration", position: 0 });
    expect(await column("configuration")).toEqual([
      ["Self", 0],
      ["Measure the shaft", 1],
      ["Pick the cabin", 2],
    ]);
    // Past the end means last.
    const moved = await moveTask(db, pm, { id: cabin.id, stage: "installation", position: 99 });
    expect(moved).toEqual({ stage: "installation", position: 1 });
    expect(await column("configuration")).toEqual([
      ["Self", 0],
      ["Measure the shaft", 1],
    ]);
    expect(await column("installation")).toEqual([
      ["Mount rails", 0],
      ["Pick the cabin", 1],
    ]);
    expect(await audit(cabin.id)).toEqual(["projects.task.create", "projects.task.move"]);
    const history = await listProjectHistory(db, pm, { id: projectId });
    expect(history.find((e) => e.taskId === cabin.id && e.type === "task.moved")?.data).toEqual({
      from: "configuration",
      to: "installation",
    });
  });

  it("lets a worker move and finish only their own or their department's tasks", async () => {
    const board = await getBoard(db, pm, { id: projectId });
    const shaft = board.find((t) => t.title === "Measure the shaft")!;
    const rails = board.find((t) => t.title === "Mount rails")!;
    const self = board.find((t) => t.title === "Self")!;
    await moveTask(db, installer, { id: shaft.id, stage: "ordering", position: 0 });
    await setTaskStatus(db, installer, { id: shaft.id, status: "done" }, deps);
    // A department task: any of its people.
    await setTaskStatus(db, colleague, { id: rails.id, status: "done" }, deps);
    await setTaskStatus(db, colleague, { id: rails.id, status: "open" }, deps);
    // Someone else's task.
    await expect(
      moveTask(db, colleague, { id: shaft.id, stage: "configuration", position: 0 }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      setTaskStatus(db, installer, { id: self.id, status: "done" }),
    ).rejects.toBeInstanceOf(Forbidden);
    // Cancelling and planning need projects.task.write.
    await expect(
      setTaskStatus(db, installer, { id: shaft.id, status: "cancelled" }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      createTask(db, installer, { projectId, stage: "ordering", title: "Mine" }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      updateTask(db, installer, { id: shaft.id, version: 1, title: "Renamed" }),
    ).rejects.toBeInstanceOf(Forbidden);
    const detail = await getTask(db, installer, { id: shaft.id });
    expect(detail.task).toMatchObject({
      status: "done",
      doneBy: installer.userId,
      stage: "ordering",
    });
    expect(detail.canWork).toBe(true);
    expect((await getTask(db, colleague, { id: shaft.id })).canWork).toBe(false);
    await expect(
      setTaskStatus(db, installer, { id: shaft.id, status: "done" }),
    ).rejects.toMatchObject({ code: "status_unchanged" });
  });

  it("lists a person's open tasks and their department's unassigned ones", async () => {
    const mine = await listMyTasks(db, colleague);
    expect(mine.map((m) => m.task.title)).toEqual(["Mount rails"]);
    expect(mine[0]).toMatchObject({ projectTitle: "Board project" });
    expect((await listMyTasks(db, installer)).map((m) => m.task.title)).toEqual(["Mount rails"]);
  });

  it("edits with a version check and reassigns, telling only the new people", async () => {
    const board = await getBoard(db, pm, { id: projectId });
    const self = board.find((t) => t.title === "Self")!;
    await updateTask(db, pm, {
      id: self.id,
      version: self.version,
      title: "Order the motor",
      dueOn: "2027-01-15",
    });
    await expect(
      updateTask(db, pm, { id: self.id, version: self.version, title: "Stale" }),
    ).rejects.toMatchObject({ code: "stale_task" });
    const fresh = (await getTask(db, pm, { id: self.id })).task;
    const before = (await inbox(colleague.userId)).length;
    await assignTask(db, pm, { id: self.id, version: fresh.version, assigneeId: colleague.userId });
    expect((await inbox(colleague.userId)).length).toBe(before + 1);
    // With the department set and the person taken off, the department hears about it.
    const v = (await getTask(db, pm, { id: self.id })).task.version;
    await assignTask(db, pm, {
      id: self.id,
      version: v,
      assigneeId: colleague.userId,
      departmentRole: "installation",
    });
    const installerBefore = (await inbox(installer.userId)).length;
    await assignTask(db, pm, {
      id: self.id,
      version: v + 1,
      assigneeId: null,
      departmentRole: "installation",
    });
    expect((await inbox(installer.userId)).at(-1)).toMatchObject({
      template: "projects.task.department",
      data: { taskId: self.id },
    });
    expect((await inbox(installer.userId)).length).toBe(installerBefore + 1);
    await assignTask(db, pm, { id: self.id, version: v + 2, assigneeId: colleague.userId });
    expect(await audit(self.id)).toEqual([
      "projects.task.create",
      "projects.task.move",
      "projects.task.update",
      "projects.task.assign",
      "projects.task.assign",
      "projects.task.assign",
      "projects.task.assign",
    ]);
  });

  it("finds projects with an open task past its due day (the overview's link)", async () => {
    const ids = async (overdueOn: string) =>
      (await listProjects(db, pm, { overdueOn })).map((p) => p.id);
    // "Order the motor" is due 2027-01-15.
    expect(await ids("2027-01-15")).not.toContain(projectId);
    expect(await ids("2027-01-16")).toContain(projectId);
  });

  it("keeps comments, which only their author or a planner can hide", async () => {
    const task = (await getBoard(db, pm, { id: projectId })).find(
      (t) => t.title === "Mount rails",
    )!;
    const { id } = await commentTask(db, installer, {
      taskId: task.id,
      body: "Rails arrive Monday",
    });
    // Any worker may discuss any task.
    const { id: other } = await commentTask(db, accountant, { taskId: task.id, body: "Invoice?" });
    await expect(hideTaskComment(db, colleague, { id })).rejects.toBeInstanceOf(Forbidden);
    await hideTaskComment(db, installer, { id });
    await hideTaskComment(db, pm, { id: other });
    await expect(hideTaskComment(db, installer, { id })).rejects.toMatchObject({
      code: "already_hidden",
    });
    const detail = await getTask(db, pm, { id: task.id });
    expect(detail.comments).toMatchObject([
      { id, body: null, hidden: true },
      { id: other, body: null, hidden: true },
    ]);
    // The text stays in the database; it is never edited.
    const raw = await db
      .execute(sql`UPDATE projects.task_comment SET body = 'x' WHERE id = ${id}`)
      .catch((e: unknown) => e);
    expect(String((raw as { cause?: Error }).cause?.message)).toMatch(/never edited/);
  });

  it("attaches the worker's own project uploads to a task, once", async () => {
    const task = (await getBoard(db, pm, { id: projectId })).find(
      (t) => t.title === "Mount rails",
    )!;
    const fileId = await upload(installer);
    await attachProjectFiles(db, installer, { projectId, taskId: task.id, fileIds: [fileId] });
    expect((await getTask(db, pm, { id: task.id })).files.map((f) => f.id)).toEqual([fileId]);
    expect(await listProjectFiles(db, pm, { id: projectId })).toMatchObject([
      { id: fileId, taskId: task.id },
    ]);
    await expect(
      attachProjectFiles(db, installer, { projectId, taskId: task.id, fileIds: [fileId] }),
    ).rejects.toMatchObject({ code: "file_already_attached" });
    // Someone else's upload, or one for another module, is not found.
    const theirs = await upload(colleague);
    await expect(
      attachProjectFiles(db, installer, { projectId, taskId: task.id, fileIds: [theirs] }),
    ).rejects.toMatchObject({ status: 404 });
    const servicing = await upload(installer, "servicing");
    await expect(
      attachProjectFiles(db, installer, { projectId, taskId: task.id, fileIds: [servicing] }),
    ).rejects.toMatchObject({ status: 404 });
    // The project's own files need a planner.
    await expect(
      attachProjectFiles(db, installer, { projectId, fileIds: [await upload(installer)] }),
    ).rejects.toBeInstanceOf(Forbidden);
    await attachProjectFiles(db, pm, { projectId, fileIds: [await upload(pm)] });
    expect(await listProjectFiles(db, pm, { id: projectId })).toHaveLength(2);
  });

  it("freezes the board of a cancelled project", async () => {
    const id = await project("Cancelled one");
    const { id: taskId } = await createTask(db, pm, {
      projectId: id,
      stage: "ordering",
      title: "T",
    });
    await setProjectStatus(db, pm, { id, status: "cancelled", reason: "Client withdrew" });
    await expect(
      moveTask(db, pm, { id: taskId, stage: "installation", position: 0 }),
    ).rejects.toMatchObject({ code: "project_not_active" });
    await expect(commentTask(db, pm, { taskId, body: "Late" })).rejects.toMatchObject({
      code: "project_not_active",
    });
    await expect(
      createTask(db, pm, { projectId: id, stage: "ordering", title: "New" }),
    ).rejects.toMatchObject({ code: "project_not_active" });
  });

  it("needs projects.read to see the board", async () => {
    const outsider = actor(technician, "technician", []);
    await expect(getBoard(db, outsider, { id: projectId })).rejects.toBeInstanceOf(Forbidden);
    await expect(listMyTasks(db, outsider)).rejects.toBeInstanceOf(Forbidden);
    await expect(getTask(db, pm, { id: newId() })).rejects.toMatchObject({ status: 404 });
  });
});
