import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { demoIdno } from "../../scripts/seed/demo-register";
import { listStaff, syncCatalog } from "../../src/modules/identity";
import {
  advanceStage,
  createFakeCrew,
  createFakePrepayment,
  createProject,
  getProject,
  listProjectHistory,
  listProjects,
  setProjectStatus,
  stepBackStage,
  updateProject,
} from "../../src/modules/projects";
import { createBuilding, createClient } from "../../src/modules/register";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * M4 phase 1 (plan row 1, acceptance 1 at service level): projects linked to
 * a client and building move through the four stages; every change is
 * audited and lands in the project history.
 */
describeWithDb("projects", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let pm: UserActor;
  let technician: string;
  let clientId: string;
  let buildingId: string;
  let otherBuildingId: string;
  let n = 0;
  const t0 = new Date("2026-12-13T09:00:00Z");
  const deps = { now: () => t0, prepayment: createFakePrepayment(), crew: createFakeCrew() };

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

  async function client() {
    n += 1;
    const { id } = await createClient(db, pm, {
      legalName: `Project Client ${n} SRL`,
      legalAddress: "str. Test 1, Chișinău",
      idno: demoIdno(7000 + n),
      documentLocale: "ro",
    });
    const { id: b } = await createBuilding(db, pm, {
      clientId: id,
      type: "commercial",
      addressLine: `str. Test ${n}`,
    });
    return { clientId: id, buildingId: b };
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    pm = actor(await createUser(db, { role: "projects" }), "projects", PERMISSION_CODES);
    technician = await createUser(db, { role: "technician" });
    ({ clientId, buildingId } = await client());
    ({ buildingId: otherBuildingId } = await client());
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("creates a numbered project for a client's building, with four stages and a history", async () => {
    const { id, number } = await createProject(
      db,
      pm,
      { title: "Lift install, block A", clientId, buildingId, managerId: pm.userId },
      deps,
    );
    expect(number).toMatch(/^PRJ-\d{4}$/);
    const { project, stages } = await getProject(db, pm, { id });
    expect(project).toMatchObject({ currentStage: "configuration", status: "active", version: 1 });
    expect(stages.map((s) => [s.kind, s.startedAt !== null])).toEqual([
      ["configuration", true],
      ["ordering", false],
      ["procurement", false],
      ["installation", false],
    ]);
    expect(await audit(id)).toEqual(["projects.project.create"]);
    expect(await listProjectHistory(db, pm, { id })).toMatchObject([
      { type: "project.created", actorId: pm.userId, data: { number } },
    ]);
    const outbox = await db.execute<{ event_type: string }>(
      sql`SELECT event_type FROM platform.outbox WHERE aggregate_id = ${id}`,
    );
    expect(outbox.rows.map((r) => r.event_type)).toEqual(["projects.project.created.v1"]);
  });

  it("refuses a building of another client, a manager who can't see projects and reversed dates", async () => {
    await expect(
      createProject(db, pm, { title: "Wrong", clientId, buildingId: otherBuildingId }),
    ).rejects.toMatchObject({ code: "building_not_of_client" });
    // The database holds the rule too.
    const raw = await db
      .execute(
        sql`INSERT INTO projects.project (id, number, title, client_id, building_id, created_by, updated_by)
            VALUES (${newId()}, 'PRJ-9999', 'Raw', ${clientId}, ${otherBuildingId}, ${pm.userId}, ${pm.userId})`,
      )
      .catch((e: unknown) => e);
    expect(String((raw as { cause?: Error }).cause?.message)).toMatch(/another client/);
    await expect(
      createProject(db, pm, { title: "Wrong", clientId, buildingId, managerId: technician }),
    ).rejects.toMatchObject({ code: "manager_no_access" });
    await expect(
      createProject(db, pm, {
        title: "Dates",
        clientId,
        buildingId,
        plannedStart: "2027-02-01",
        plannedEnd: "2027-01-01",
      }),
    ).rejects.toThrow();
  });

  it("moves one stage at a time, steps back with a reason and completes after installation", async () => {
    const { id } = await createProject(db, pm, { title: "Stages", clientId, buildingId }, deps);
    await advanceStage(db, pm, { id, from: "configuration" }, deps);
    // A second click on the same page names the stage it saw: nothing is skipped.
    await expect(advanceStage(db, pm, { id, from: "configuration" }, deps)).rejects.toMatchObject({
      code: "stage_changed",
      status: 409,
    });
    await advanceStage(db, pm, { id, from: "ordering" }, deps);
    await stepBackStage(db, pm, { id, from: "procurement", reason: "Order was wrong" }, deps);
    let { project, stages } = await getProject(db, pm, { id });
    expect(project.currentStage).toBe("ordering");
    expect(stages.find((s) => s.kind === "ordering")?.completedAt).toBeNull();
    expect(stages.find((s) => s.kind === "configuration")?.completedBy).toBe(pm.userId);

    for (const from of ["ordering", "procurement", "installation"] as const) {
      await advanceStage(db, pm, { id, from }, deps);
    }
    ({ project, stages } = await getProject(db, pm, { id }));
    expect(project).toMatchObject({ currentStage: "installation", status: "completed" });
    expect(stages.every((s) => s.completedAt !== null)).toBe(true);
    await expect(advanceStage(db, pm, { id, from: "installation" }, deps)).rejects.toMatchObject({
      code: "project_not_active",
    });

    const types = (await listProjectHistory(db, pm, { id })).map((e) => e.type).reverse();
    expect(types).toEqual([
      "project.created",
      "stage.advanced",
      "stage.advanced",
      "stage.reopened",
      "stage.advanced",
      "stage.advanced",
      "project.completed",
    ]);
    const audits = await audit(id);
    expect(audits.filter((a) => a === "projects.project.stage_advance")).toHaveLength(5);
    expect(audits).toContain("projects.project.stage_back");
    const completed = await db.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM platform.outbox
           WHERE aggregate_id = ${id} AND event_type = 'projects.stage.completed.v1'`,
    );
    expect(completed.rows[0]!.n).toBe(5);
  });

  it("holds, resumes and cancels; a cancelled project stays cancelled", async () => {
    const { id } = await createProject(db, pm, { title: "Status", clientId, buildingId }, deps);
    await setProjectStatus(db, pm, { id, status: "on_hold" }, deps);
    await expect(advanceStage(db, pm, { id, from: "configuration" }, deps)).rejects.toMatchObject({
      code: "project_not_active",
    });
    await setProjectStatus(db, pm, { id, status: "active" }, deps);
    await expect(setProjectStatus(db, pm, { id, status: "cancelled" })).rejects.toThrow();
    await setProjectStatus(db, pm, { id, status: "cancelled", reason: "Client withdrew" }, deps);
    await expect(setProjectStatus(db, pm, { id, status: "active" })).rejects.toMatchObject({
      code: "status_not_allowed",
    });
    // The database refuses it too.
    await expect(
      db.execute(sql`UPDATE projects.project SET status = 'active' WHERE id = ${id}`),
    ).rejects.toThrow();
    expect(await listProjects(db, pm, { open: true })).not.toContainEqual(
      expect.objectContaining({ id }),
    );
  });

  it("edits with the version seen; a stale edit is refused", async () => {
    const { id } = await createProject(db, pm, { title: "Edit me", clientId, buildingId }, deps);
    await updateProject(
      db,
      pm,
      { id, version: 1, title: "Edited", plannedEnd: "2027-03-01" },
      deps,
    );
    await expect(updateProject(db, pm, { id, version: 1, title: "Again" })).rejects.toMatchObject({
      code: "stale_project",
    });
    const { project } = await getProject(db, pm, { id });
    expect(project).toMatchObject({ title: "Edited", plannedEnd: "2027-03-01", version: 2 });
    expect((await listProjectHistory(db, pm, { id }))[0]).toMatchObject({
      type: "project.updated",
      data: { fields: ["title", "plannedEnd"] },
    });
    expect(await listProjects(db, pm, { q: "edited" })).toContainEqual(
      expect.objectContaining({ id }),
    );
  });

  it("keeps history append only", async () => {
    const { id } = await createProject(db, pm, { title: "History", clientId, buildingId }, deps);
    const error = await db
      .execute(sql`UPDATE projects.project_event SET type = 'x.y.z' WHERE project_id = ${id}`)
      .catch((e: unknown) => e);
    expect(String((error as { cause?: Error }).cause?.message)).toMatch(/append only/);
  });

  it("lists staff who can see projects, by name", async () => {
    const staff = await listStaff(db, pm, { permission: "projects.read" });
    expect(staff.map((s) => s.id)).toContain(pm.userId);
    expect(staff.map((s) => s.id)).not.toContain(technician);
  });

  it("refuses people without the rights, whatever the input", async () => {
    const reader = actor(pm.userId, "sales", ["projects.read", "register.read"]);
    const id = newId();
    await expect(
      createProject(db, reader, { title: "x", clientId, buildingId }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      advanceStage(db, reader, { id, from: "configuration" }, deps),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(getProject(db, reader, { id })).rejects.toMatchObject({ status: 404 });
    const nobody = actor(pm.userId, "technician", ["register.read"]);
    await expect(listProjects(db, nobody)).rejects.toBeInstanceOf(Forbidden);
    await expect(listProjectHistory(db, nobody, { id })).rejects.toBeInstanceOf(Forbidden);
  });
});
