import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { demoIdno } from "../../scripts/seed/demo-register";
import { syncCatalog } from "../../src/modules/identity";
import {
  addPermit,
  cancelPermit,
  createProject,
  getConfiguration,
  listProjectHistory,
  movePermit,
  setProjectStatus,
  setStepStatus,
  updatePermit,
} from "../../src/modules/projects";
import { createBuilding, createClient } from "../../src/modules/register";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * CRM revision 2 PR B (ADR-080): Shaft Construction and Installation Design
 * steps inside Configuration, and the Permits board (CTSiC, INST, others).
 * Installation Design is done only when every permit is approved or cancelled.
 */
describeWithDb("project steps and permits", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let pm: UserActor;
  let technician: string;
  let n = 0;
  const t0 = new Date("2026-12-15T09:00:00Z");
  const deps = { now: () => t0 };

  const actor = (userId: string, role: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role,
    permissions: new Set(perms),
    requestId: newId(),
  });

  async function project() {
    n += 1;
    const { id: clientId } = await createClient(db, pm, {
      legalName: `Permit Client ${n} SRL`,
      legalAddress: "str. Test 1, Chișinău",
      idno: demoIdno(7500 + n),
      documentLocale: "ro",
    });
    const { id: buildingId } = await createBuilding(db, pm, {
      clientId,
      type: "residential",
      addressLine: `str. Avizului ${n}`,
    });
    const { id } = await createProject(db, pm, { title: `Bloc ${n}`, clientId, buildingId }, deps);
    return id;
  }

  const config = (id: string) => getConfiguration(db, pm, { id });

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    pm = actor(await createUser(db, { role: "projects" }), "projects", PERMISSION_CODES);
    technician = await createUser(db, { role: "technician" });
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("starts a project with both steps and the CTSiC and INST permits", async () => {
    const id = await project();
    const c = await config(id);
    expect(c.steps.map((s) => [s.kind, s.status])).toEqual([
      ["shaft_construction", "not_started"],
      ["installation_design", "not_started"],
    ]);
    expect(c.permits.map((p) => [p.authority, p.status])).toEqual([
      ["ctsic", "to_prepare"],
      ["inst", "to_prepare"],
    ]);
  });

  it("marks Installation Design done only when every permit is approved or cancelled", async () => {
    const id = await project();
    let c = await config(id);
    const design = c.steps.find((s) => s.kind === "installation_design")!;
    await expect(
      setStepStatus(
        db,
        pm,
        { projectId: id, kind: "installation_design", status: "done", version: 1 },
        deps,
      ),
    ).rejects.toMatchObject({ code: "permits_open", status: 409 });

    const [ctsic, inst] = c.permits;
    await movePermit(db, pm, { id: ctsic!.id, version: 1, status: "submitted" }, deps);
    await movePermit(db, pm, { id: ctsic!.id, version: 2, status: "approved" }, deps);
    await cancelPermit(db, pm, { id: inst!.id, version: 1, reason: "Not needed here" }, deps);
    await setStepStatus(
      db,
      pm,
      { projectId: id, kind: "installation_design", status: "done", version: design.version },
      deps,
    );

    c = await config(id);
    expect(c.permits[0]).toMatchObject({
      status: "approved",
      submittedOn: "2026-12-15",
      receivedOn: "2026-12-15",
    });
    expect(c.permits[1]).toMatchObject({ status: "cancelled", cancelReason: "Not needed here" });
    expect(c.steps[1]).toMatchObject({ status: "done", updatedBy: pm.userId, version: 2 });

    // A new permit reopens the step.
    await addPermit(
      db,
      pm,
      { projectId: id, authority: "other", authorityName: "Primăria Chișinău" },
      deps,
    );
    c = await config(id);
    expect(c.steps[1]).toMatchObject({ status: "in_progress" });
    // One live CTSiC per project; the cancelled INST can be added again.
    await expect(
      addPermit(db, pm, { projectId: id, authority: "ctsic" }, deps),
    ).rejects.toMatchObject({ code: "permit_exists", status: 409 });
    await addPermit(db, pm, { projectId: id, authority: "inst" }, deps);
    expect(c.permits.map((p) => p.authorityName)).toContain("Primăria Chișinău");

    const types = (await listProjectHistory(db, pm, { id })).map((e) => e.type);
    expect(types).toEqual(
      expect.arrayContaining(["permit.moved", "permit.cancelled", "permit.added", "step.changed"]),
    );
  });

  it("edits a permit with the version seen; a cancelled permit is final", async () => {
    const id = await project();
    const [ctsic, inst] = (await config(id)).permits;
    await updatePermit(
      db,
      pm,
      {
        id: ctsic!.id,
        version: 1,
        responsibleId: pm.userId,
        documentNumber: "CTSiC-17/2026",
        submittedOn: "2026-12-10",
        receivedOn: "2026-12-14",
        notes: "Sent by courier",
      },
      deps,
    );
    await expect(
      updatePermit(db, pm, { id: ctsic!.id, version: 1, notes: "late" }, deps),
    ).rejects.toMatchObject({ code: "stale_permit" });
    await expect(
      updatePermit(
        db,
        pm,
        { id: ctsic!.id, version: 2, submittedOn: "2026-12-14", receivedOn: "2026-12-10" },
        deps,
      ),
    ).rejects.toMatchObject({ name: "ZodError" });
    await expect(
      updatePermit(db, pm, { id: ctsic!.id, version: 2, responsibleId: technician }, deps),
    ).rejects.toMatchObject({ code: "responsible_no_access" });

    await cancelPermit(db, pm, { id: inst!.id, version: 1, reason: "Duplicate" }, deps);
    await expect(
      movePermit(db, pm, { id: inst!.id, version: 2, status: "to_prepare" }, deps),
    ).rejects.toMatchObject({ code: "permit_cancelled" });
    // The database holds it too.
    await expect(
      db.execute(sql`UPDATE projects.permit SET status = 'to_prepare', cancel_reason = NULL,
                       version = version + 1 WHERE id = ${inst!.id}`),
    ).rejects.toMatchObject({
      cause: expect.objectContaining({ message: expect.stringMatching(/cancelled one is final/) }),
    });
    expect((await config(id)).permits[0]).toMatchObject({
      documentNumber: "CTSiC-17/2026",
      responsibleId: pm.userId,
      notes: "Sent by courier",
    });
  });

  it("changes nothing on a closed project", async () => {
    const id = await project();
    const [ctsic] = (await config(id)).permits;
    await setProjectStatus(db, pm, { id, status: "cancelled", reason: "Client withdrew" }, deps);
    await expect(
      movePermit(db, pm, { id: ctsic!.id, version: 1, status: "submitted" }, deps),
    ).rejects.toMatchObject({ code: "project_not_active" });
    await expect(
      setStepStatus(
        db,
        pm,
        { projectId: id, kind: "shaft_construction", status: "in_progress", version: 1 },
        deps,
      ),
    ).rejects.toMatchObject({ code: "project_not_active" });
  });

  it("refuses people without projects.manage", async () => {
    const id = await project();
    const [ctsic] = (await config(id)).permits;
    const reader = actor(pm.userId, "installation", ["projects.read", "projects.task.work"]);
    await expect(getConfiguration(db, reader, { id })).resolves.toBeTruthy();
    await expect(
      movePermit(db, reader, { id: ctsic!.id, version: 1, status: "submitted" }, deps),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      addPermit(db, reader, { projectId: id, authority: "inst" }, deps),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      setStepStatus(
        db,
        reader,
        { projectId: id, kind: "shaft_construction", status: "done", version: 1 },
        deps,
      ),
    ).rejects.toBeInstanceOf(Forbidden);
    const nobody = actor(pm.userId, "technician", ["register.read"]);
    await expect(getConfiguration(db, nobody, { id })).rejects.toBeInstanceOf(Forbidden);
  });
});
