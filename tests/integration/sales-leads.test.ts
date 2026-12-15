import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { syncCatalog } from "../../src/modules/identity";
import { createBuilding, createClient } from "../../src/modules/register";
import {
  addElevatorSpec,
  attachSalesFiles,
  createLead,
  getOpportunity,
  listElevatorSpecs,
  listOpportunityHistory,
  listSalesFiles,
  listSpecRequests,
  markLost,
  moveOpportunity,
  qualifyOpportunity,
  removeElevatorSpec,
  updateElevatorSpec,
  updateOpportunity,
} from "../../src/modules/sales";
import { type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { demoIdno } from "../../scripts/seed/demo-register";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * CRM revision 2, PR A (acceptance 1 to 3): a lead needs a name, a contact and
 * a source; it keeps the client's project and building stage; the client's
 * elevator specification is recorded as blocks, and entering Offer needs one.
 * Sales files (M6 phase 2) and vendor requests made before stay as they were.
 */
describeWithDb("sales leads and the client's elevator specification", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let owner: UserActor;
  let colleague: UserActor;
  const t0 = new Date("2026-12-13T09:00:00Z");
  const deps = { now: () => t0 };
  const SALES: PermissionCode[] = [
    "register.read",
    "register.client.write",
    "register.building.write",
    "sales.read",
    "sales.write",
    "identity.self.manage",
  ];

  const actor = (userId: string, role: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role,
    permissions: new Set(perms),
    requestId: newId(),
  });
  async function upload(by: UserActor, ownerModule = "sales", status = "verified") {
    const id = newId();
    await db.execute(sql`
      INSERT INTO documents.file (id, bucket, object_key, original_name, mime_type, size_bytes, sha256, owner_module, uploaded_by, upload_status, scan_status)
      VALUES (${id}, 'files', ${`${ownerModule}/${id}`}, 'spec.pdf', 'application/pdf', 10, ${"c".repeat(64)}, ${ownerModule}, ${by.userId}, ${status}, 'clean')`);
    return id;
  }
  const lead = async (title: string) =>
    (
      await createLead(
        db,
        owner,
        { title, prospectName: "Prospect", prospectPhone: "069000000", source: "phone" },
        deps,
      )
    ).id;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    owner = actor(await createUser(db, { role: "sales" }), "sales", SALES);
    colleague = actor(await createUser(db, { role: "sales" }), "sales", SALES);
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("keeps a lead with only a name, phone and source, and fills its title", async () => {
    const { id } = await createLead(
      db,
      owner,
      {
        prospectName: "Ion Popescu",
        prospectPhone: "069 123 456",
        source: "website",
        projectStage: "design_approved",
        buildingStage: "under_construction",
      },
      deps,
    );
    expect(await getOpportunity(db, owner, { id })).toMatchObject({
      title: "Ion Popescu",
      source: "website",
      projectStage: "design_approved",
      buildingStage: "under_construction",
    });
    // No phone and no email, or no source: refused.
    await expect(
      createLead(db, owner, { prospectName: "Ion", source: "phone" }),
    ).rejects.toMatchObject({
      issues: [expect.objectContaining({ message: "errors.contactRequired" })],
    });
    await expect(
      createLead(db, owner, { prospectName: "Ion", prospectPhone: "069000000" } as never),
    ).rejects.toThrow();
    // The database holds the stage lists too.
    const raw = await db
      .execute(sql`UPDATE sales.opportunity SET project_stage = 'soon' WHERE id = ${id}`)
      .catch((e: unknown) => e);
    expect(String((raw as { cause?: Error }).cause?.message)).toMatch(/project_stage/);
  });

  it("names a client's lead after the client and its building when the title is empty", async () => {
    const admin = actor(owner.userId, "sales", SALES);
    const { id: clientId } = await createClient(db, admin, {
      legalName: "Spec Client SRL",
      legalAddress: "str. Test 3, Chișinău",
      idno: demoIdno(7950),
    });
    const { id: buildingId } = await createBuilding(db, admin, {
      clientId,
      type: "residential",
      addressLine: "str. Ismail 12",
    });
    const { id } = await createLead(
      db,
      owner,
      { clientId, buildingId, source: "existing_client" },
      deps,
    );
    expect((await getOpportunity(db, owner, { id })).title).toBe("Spec Client SRL, str. Ismail 12");
    // An old lead without a contact is asked for one when it is saved again.
    await expect(
      updateOpportunity(db, owner, { id, version: 1, prospectName: "Ion", source: "phone" }),
    ).rejects.toMatchObject({
      issues: [expect.objectContaining({ message: "errors.contactRequired" })],
    });
  });

  it("adds, changes and removes specification blocks, with audit and history", async () => {
    const opportunityId = await lead("Spec blocks");
    const { id } = await addElevatorSpec(
      db,
      owner,
      {
        opportunityId,
        quantity: 2,
        kind: "passenger",
        loadKg: 630,
        speed: "1,6",
        stops: 9,
        shaftWidthMm: 1700,
        shaftDepthMm: 1800,
        machineRoom: "without",
        doorType: "Automatic telescopic",
        doorWidthMm: 900,
      },
      deps,
    );
    expect(await listElevatorSpecs(db, owner, { id: opportunityId })).toMatchObject([
      { id, quantity: 2, kind: "passenger", speed: "1.60", machineRoom: "without", version: 1 },
    ]);
    await updateElevatorSpec(
      db,
      colleague,
      { id, version: 1, quantity: 3, kind: "passenger", notes: "Client sent drawings" },
      deps,
    );
    await expect(
      updateElevatorSpec(db, owner, { id, version: 1, quantity: 1, kind: "freight" }),
    ).rejects.toMatchObject({ code: "stale_elevator_spec" });
    expect(await listElevatorSpecs(db, owner, { id: opportunityId })).toMatchObject([
      { quantity: 3, loadKg: null, notes: "Client sent drawings", version: 2 },
    ]);
    // The database keeps a block on its opportunity.
    const other = await lead("Other spec home");
    const moved = await db
      .execute(
        sql`UPDATE sales.elevator_spec SET opportunity_id = ${other}, version = version + 1 WHERE id = ${id}`,
      )
      .catch((e: unknown) => e);
    expect(String((moved as { cause?: Error }).cause?.message)).toMatch(/stays on its opportunity/);
    // Two removes at once: one removes, the other finds nothing (not a crash).
    const both = await Promise.allSettled([
      removeElevatorSpec(db, owner, { id }, deps),
      removeElevatorSpec(db, colleague, { id }, deps),
    ]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(both.find((r) => r.status === "rejected")).toMatchObject({
      reason: expect.objectContaining({ status: 404 }),
    });
    expect(await listElevatorSpecs(db, owner, { id: opportunityId })).toEqual([]);
    expect(
      (await listOpportunityHistory(db, owner, { id: opportunityId })).map((e) => e.type),
    ).toEqual([
      "elevator_spec.removed",
      "elevator_spec.updated",
      "elevator_spec.added",
      "opportunity.created",
    ]);
    const { rows } = await db.execute<{ action: string }>(sql`
      SELECT action FROM audit.audit_log WHERE entity_id = ${id} ORDER BY id`);
    expect(rows.map((r) => r.action)).toEqual([
      "sales.elevator_spec.add",
      "sales.elevator_spec.update",
      "sales.elevator_spec.remove",
    ]);
  });

  it("needs a specification block to move into Offer", async () => {
    const admin = actor(owner.userId, "sales", SALES);
    const { id: clientId } = await createClient(db, admin, {
      legalName: "Offer Gate SRL",
      legalAddress: "str. Test 4, Chișinău",
      idno: demoIdno(7951),
    });
    const { id: buildingId } = await createBuilding(db, admin, {
      clientId,
      type: "commercial",
      addressLine: "str. Poarta 1",
    });
    const id = await lead("Offer gate");
    await qualifyOpportunity(db, owner, { id, version: 1, clientId, buildingId }, deps);
    await expect(
      moveOpportunity(db, owner, { id, from: "qualified", stage: "offer", position: 0 }),
    ).rejects.toMatchObject({ code: "spec_required" });
    await addElevatorSpec(db, owner, { opportunityId: id, quantity: 1, kind: "bed" });
    await expect(
      moveOpportunity(db, owner, { id, from: "qualified", stage: "offer", position: 0 }),
    ).resolves.toMatchObject({ stage: "offer" });
  });

  it("lists vendor requests made before revision 2, read only", async () => {
    const opportunityId = await lead("Old request");
    const requestId = newId();
    await db.execute(sql`
      INSERT INTO sales.vendor_spec_request (id, opportunity_id, vendor_name, requirements, requested_by)
      VALUES (${requestId}, ${opportunityId}, 'Vendor A', '8 stops, 630 kg', ${owner.userId})`);
    expect(await listSpecRequests(db, owner, { id: opportunityId })).toMatchObject([
      { id: requestId, status: "requested", vendorName: "Vendor A" },
    ]);
  });

  it("attaches files once, and refuses work on a lost opportunity", async () => {
    const opportunityId = await lead("Files");
    await attachSalesFiles(db, owner, { opportunityId, fileIds: [await upload(owner)] });
    expect((await listSalesFiles(db, owner, { id: opportunityId }))[0]).toMatchObject({
      purpose: "other",
      specRequestId: null,
    });
    // Only this user's verified sales uploads.
    await expect(
      attachSalesFiles(db, owner, { opportunityId, fileIds: [await upload(colleague)] }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      attachSalesFiles(db, owner, { opportunityId, fileIds: [await upload(owner, "projects")] }),
    ).rejects.toMatchObject({ status: 404 });
    // A file has one owner: attaching it again is a clear conflict.
    const used = (await listSalesFiles(db, owner, { id: opportunityId }))[0]!.id;
    const other = await lead("Other");
    await expect(
      attachSalesFiles(db, owner, { opportunityId: other, fileIds: [used] }),
    ).rejects.toMatchObject({ code: "file_already_attached" });
    const spec = await addElevatorSpec(db, owner, { opportunityId, quantity: 1, kind: "freight" });
    await markLost(db, owner, { id: opportunityId, reason: "No budget" });
    await expect(
      addElevatorSpec(db, owner, { opportunityId, quantity: 1, kind: "freight" }),
    ).rejects.toMatchObject({ code: "opportunity_closed" });
    await expect(removeElevatorSpec(db, owner, { id: spec.id })).rejects.toMatchObject({
      code: "opportunity_closed",
    });
    await expect(
      attachSalesFiles(db, owner, { opportunityId, fileIds: [await upload(owner)] }),
    ).rejects.toMatchObject({ code: "opportunity_closed" });
    const file = await db
      .execute(
        sql`UPDATE sales.sales_file SET purpose = 'spec' WHERE opportunity_id = ${opportunityId}`,
      )
      .catch((e: unknown) => e);
    expect(String((file as { cause?: Error }).cause?.message)).toMatch(/append only/);
  });

  it("refuses readers and people without sales rights", async () => {
    const opportunityId = await lead("Rights");
    const reader = actor(colleague.userId, "legal", ["sales.read"]);
    await expect(
      addElevatorSpec(db, reader, { opportunityId, quantity: 1, kind: "passenger" }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(listElevatorSpecs(db, reader, { id: opportunityId })).resolves.toEqual([]);
    const nobody = actor(colleague.userId, "legal", []);
    await expect(listElevatorSpecs(db, nobody, { id: opportunityId })).rejects.toBeInstanceOf(
      Forbidden,
    );
    await expect(listSalesFiles(db, nobody, { id: opportunityId })).rejects.toBeInstanceOf(
      Forbidden,
    );
  });
});
