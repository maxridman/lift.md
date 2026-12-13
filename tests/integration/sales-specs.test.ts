import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { syncCatalog } from "../../src/modules/identity";
import { listMyNotifications } from "../../src/modules/notifications";
import {
  attachSalesFiles,
  cancelSpec,
  createLead,
  listOpportunityHistory,
  listSalesFiles,
  listSpecRequests,
  markLost,
  receiveSpec,
  requestSpec,
} from "../../src/modules/sales";
import { type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * M6 phase 2 (plan row 2, acceptance 2): sales records a vendor
 * specification request and, when it arrives, its file; received and
 * cancelled are final; the owner hears about the arrival.
 */
describeWithDb("sales vendor specifications", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let owner: UserActor;
  let colleague: UserActor;
  const t0 = new Date("2026-12-13T09:00:00Z");
  const deps = { now: () => t0 };
  const SALES: PermissionCode[] = [
    "register.read",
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
    (await createLead(db, owner, { title, prospectName: "Prospect" }, deps)).id;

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

  it("requests a specification, receives it with its file and tells the owner", async () => {
    const opportunityId = await lead("Spec flow");
    const { id } = await requestSpec(
      db,
      owner,
      {
        opportunityId,
        vendorName: "Vendor A",
        requirements: "8 stops, 630 kg",
        neededBy: "2026-12-20",
      },
      deps,
    );
    expect(await listSpecRequests(db, owner, { id: opportunityId })).toMatchObject([
      { id, status: "requested", vendorName: "Vendor A", neededBy: "2026-12-20" },
    ]);
    const fileId = await upload(colleague);
    await receiveSpec(db, colleague, { id, fileIds: [fileId] }, deps);
    expect(await listSpecRequests(db, owner, { id: opportunityId })).toMatchObject([
      { id, status: "received", receivedBy: colleague.userId },
    ]);
    expect(await listSalesFiles(db, owner, { id: opportunityId })).toMatchObject([
      { id: fileId, purpose: "spec", specRequestId: id, name: "spec.pdf" },
    ]);
    expect(
      (await listOpportunityHistory(db, owner, { id: opportunityId })).map((e) => e.type),
    ).toEqual(["spec.received", "spec.requested", "opportunity.created"]);
    const bell = await listMyNotifications(db, owner);
    expect(bell.items).toEqual(
      expect.arrayContaining([expect.objectContaining({ template: "sales.spec.received" })]),
    );
    // Final: no second receipt, no cancel.
    await expect(
      receiveSpec(db, owner, { id, fileIds: [await upload(owner)] }),
    ).rejects.toMatchObject({
      code: "spec_final",
    });
    await expect(cancelSpec(db, owner, { id, reason: "Too late" })).rejects.toMatchObject({
      code: "spec_final",
    });
    const raw = await db
      .execute(sql`UPDATE sales.vendor_spec_request SET vendor_name = 'X' WHERE id = ${id}`)
      .catch((e: unknown) => e);
    expect(String((raw as { cause?: Error }).cause?.message)).toMatch(/final/);
  });

  it("receives only with an upload of this user for sales, and needs at least one", async () => {
    const opportunityId = await lead("Bad files");
    const { id } = await requestSpec(db, owner, {
      opportunityId,
      vendorName: "Vendor B",
      requirements: "Panoramic",
    });
    await expect(receiveSpec(db, owner, { id, fileIds: [] })).rejects.toThrow();
    await expect(
      receiveSpec(db, owner, { id, fileIds: [await upload(colleague)] }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      receiveSpec(db, owner, { id, fileIds: [await upload(owner, "projects")] }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      receiveSpec(db, owner, { id, fileIds: [await upload(owner, "sales", "rejected")] }),
    ).rejects.toMatchObject({ status: 404 });
    // The owner receiving it themselves gets no bell.
    const before = await listMyNotifications(db, owner);
    await receiveSpec(db, owner, { id, fileIds: [await upload(owner)] });
    expect(await listMyNotifications(db, owner)).toEqual(before);
  });

  it("cancels with a reason, and refuses work on a lost opportunity", async () => {
    const opportunityId = await lead("Cancel");
    const { id } = await requestSpec(db, owner, {
      opportunityId,
      vendorName: "Vendor C",
      requirements: "Freight",
    });
    await cancelSpec(db, owner, { id, reason: "Client changed plan" }, deps);
    expect(await listSpecRequests(db, owner, { id: opportunityId })).toMatchObject([
      { status: "cancelled", cancelReason: "Client changed plan", cancelledAt: t0 },
    ]);
    await attachSalesFiles(db, owner, { opportunityId, fileIds: [await upload(owner)] });
    expect((await listSalesFiles(db, owner, { id: opportunityId }))[0]).toMatchObject({
      purpose: "other",
      specRequestId: null,
    });
    // A file has one owner: attaching it again is a clear conflict.
    const used = (await listSalesFiles(db, owner, { id: opportunityId }))[0]!.id;
    const other = await lead("Other");
    await expect(
      attachSalesFiles(db, owner, { opportunityId: other, fileIds: [used] }),
    ).rejects.toMatchObject({ code: "file_already_attached" });
    await markLost(db, owner, { id: opportunityId, reason: "No budget" });
    await expect(
      requestSpec(db, owner, { opportunityId, vendorName: "V", requirements: "R" }),
    ).rejects.toMatchObject({ code: "opportunity_closed" });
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
      requestSpec(db, reader, { opportunityId, vendorName: "V", requirements: "R" }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(listSpecRequests(db, reader, { id: opportunityId })).resolves.toEqual([]);
    const nobody = actor(colleague.userId, "legal", []);
    await expect(listSalesFiles(db, nobody, { id: opportunityId })).rejects.toBeInstanceOf(
      Forbidden,
    );
  });
});
