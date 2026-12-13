import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { demoIdno } from "../../scripts/seed/demo-register";
import { vatPolicy } from "../../src/composition";
import { syncCatalog } from "../../src/modules/identity";
import { listMyNotifications } from "../../src/modules/notifications";
import {
  createProject,
  createProjectFromOffer,
  getBoard,
  getProject,
  listProjectHistory,
} from "../../src/modules/projects";
import { createBuilding, createClient } from "../../src/modules/register";
import {
  approveOffer,
  createLead,
  describeSalesContracts,
  draftOffer,
  getContractForProject,
  linkContractProject,
  listOffers,
  listOpportunityHistory,
  qualifyOpportunity,
  receiveSpec,
  requestSpec,
  submitOffer,
  updateOfferDraft,
} from "../../src/modules/sales";
import {
  PERMISSION_CODES,
  type PermissionCode,
  systemActor,
  type UserActor,
} from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { linkProjectHandler, projectFromOfferHandler } from "../../src/worker/handlers/sales";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * M6 phase 6 (plan row 6, acceptance 3): an approved offer becomes one
 * project linked to its sales contract and one "Register Contract" task for
 * Legal, made on the approver's behalf; replaying the event changes nothing;
 * an approver who cannot manage projects gets an audited skip and a bell.
 */
describeWithDb("sales hand-off to projects", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let seller: UserActor;
  let manager: UserActor;
  let salesApprover: UserActor;
  let lawyerId: string;
  let n = 0;
  const t0 = new Date("2026-12-13T09:00:00Z");
  const deps = { now: () => t0, vat: vatPolicy };
  const SALES: PermissionCode[] = ["register.read", "sales.read", "sales.write"];
  const APPROVER: PermissionCode[] = [...SALES, "sales.offer.approve", "identity.self.manage"];

  const actor = (userId: string, role: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role,
    permissions: new Set(perms),
    requestId: newId(),
  });

  /** The relayed jobs of an aggregate's events, as the worker receives them. */
  const jobs = async (aggregateId: string, type: string) =>
    (
      await db.execute<{ event_id: string; payload: unknown; occurred_at: Date }>(
        sql`SELECT event_id, payload, occurred_at FROM platform.outbox
             WHERE aggregate_id = ${aggregateId} AND event_type = ${type} ORDER BY id`,
      )
    ).rows.map((r) => ({
      data: {
        eventId: r.event_id,
        type,
        payload: r.payload,
        occurredAt: new Date(r.occurred_at).toISOString(),
      },
    }));

  /** A submitted offer on a fresh client's commercial building, approved by `by`. */
  async function approved(by: UserActor) {
    n += 1;
    const { id: clientId } = await createClient(db, admin, {
      legalName: `Handoff Client ${n} SRL`,
      legalAddress: "str. Test 2, Chișinău",
      idno: demoIdno(7800 + n),
    });
    const { id: buildingId } = await createBuilding(db, admin, {
      clientId,
      type: "commercial",
      addressLine: `str. Predare ${n}`,
    });
    const { id: opportunityId } = await createLead(
      db,
      seller,
      { title: `Lift ${n}`, prospectName: "P" },
      deps,
    );
    await qualifyOpportunity(
      db,
      seller,
      { id: opportunityId, version: 1, clientId, buildingId },
      deps,
    );
    const spec = await requestSpec(
      db,
      seller,
      { opportunityId, vendorName: "Vendor", requirements: "630 kg" },
      deps,
    );
    const fileId = newId();
    await db.execute(sql`
      INSERT INTO documents.file (id, bucket, object_key, original_name, mime_type, size_bytes, sha256, owner_module, uploaded_by, upload_status)
      VALUES (${fileId}, 'files', ${`sales/${fileId}`}, 'spec.pdf', 'application/pdf', 10, ${"d".repeat(64)}, 'sales', ${seller.userId}, 'verified')`);
    await receiveSpec(db, seller, { id: spec.id, fileIds: [fileId] }, deps);
    const { id } = await draftOffer(db, seller, { opportunityId }, deps);
    await updateOfferDraft(
      db,
      seller,
      {
        id,
        revision: 1,
        lines: [{ description: "Elevator", quantity: "1", unit: "pcs", unitPriceBani: 1_000_000n }],
      },
      deps,
    );
    const { grossBani } = await submitOffer(db, seller, { id, revision: 2 }, deps);
    await approveOffer(
      db,
      by,
      { id, milestones: [{ label: "Advance", amountBani: grossBani, dueKind: "signing" }] },
      deps,
    );
    const [offer] = await listOffers(db, seller, { opportunityId });
    return { opportunityId, offerId: id, contractId: offer!.contract!.id, clientId, buildingId };
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    // The worker loads the approver's permissions from the database: real roles.
    admin = actor(await createUser(db, { role: "admin" }), "admin", PERMISSION_CODES);
    seller = actor(await createUser(db, { role: "sales" }), "sales", SALES);
    manager = actor(await createUser(db, { role: "management" }), "management", APPROVER);
    // Holds the approval right here, but its real role cannot manage projects.
    salesApprover = actor(await createUser(db, { role: "sales" }), "sales", APPROVER);
    lawyerId = await createUser(db, { role: "legal" });
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("makes one project and one Legal task per approval, linked both ways, replay-safe", async () => {
    const { opportunityId, offerId, contractId, clientId, buildingId } = await approved(manager);
    const [job] = await jobs(offerId, "sales.offer.approved.v1");
    const fromOffer = projectFromOfferHandler(db);
    expect(await fromOffer(job!)).toBe("created");
    expect(await fromOffer(job!)).toBe("duplicate");
    // Another event for the same contract (a re-sent approval) makes nothing new.
    expect(await fromOffer({ data: { ...job!.data, eventId: newId() } })).toBe("already_created");

    const { rows } = await db.execute<{ id: string; created_by: string }>(
      sql`SELECT id, created_by FROM projects.project WHERE sales_contract_id = ${contractId}`,
    );
    expect(rows).toHaveLength(1);
    const projectId = rows[0]!.id;
    expect(rows[0]!.created_by).toBe(manager.userId);
    const { project } = await getProject(db, admin, { id: projectId });
    expect(project).toMatchObject({ clientId, buildingId, salesContractId: contractId });
    const board = await getBoard(db, admin, { id: projectId });
    expect(board).toEqual([
      expect.objectContaining({
        stage: "configuration",
        departmentRole: "legal",
        title: expect.stringMatching(/^Înregistrați contractul \(OF-\d{4}\)$/),
      }),
    ]);
    // Legal is told the task is theirs.
    const lawyer = actor(lawyerId, "legal", ["identity.self.manage", "projects.read"]);
    expect((await listMyNotifications(db, lawyer)).items.map((x) => x.template)).toContain(
      "projects.task.department",
    );

    // The created event links the contract back, once.
    const [created] = await jobs(projectId, "projects.project.created.v1");
    expect(created!.data.payload).toMatchObject({ projectId, salesContractId: contractId });
    const link = linkProjectHandler(db);
    expect(await link(created!)).toBe("linked");
    expect(await link(created!)).toBe("duplicate");
    const [offer] = await listOffers(db, seller, { opportunityId });
    expect(offer!.contract).toMatchObject({ projectId });
    const history = await listOpportunityHistory(db, seller, { id: opportunityId });
    expect(history.map((e) => e.type)).toContain("contract.project_linked");
    expect(await describeSalesContracts(db, seller, [contractId])).toEqual([
      { id: contractId, opportunityId, offerNumber: offer!.number },
    ]);
    expect((await listProjectHistory(db, admin, { id: projectId })).map((e) => e.type)).toEqual(
      expect.arrayContaining(["project.created", "task.created"]),
    );

    // The database holds the links: set once, one project per contract.
    await expect(
      db.execute(sql`UPDATE projects.project SET sales_contract_id = NULL WHERE id = ${projectId}`),
    ).rejects.toThrow();
    await expect(
      db.execute(sql`UPDATE sales.sales_contract SET project_id = NULL WHERE id = ${contractId}`),
    ).rejects.toThrow();
    const { id: twin } = await createProject(db, admin, { title: "Twin", clientId, buildingId });
    await expect(
      db.execute(
        sql`UPDATE projects.project SET sales_contract_id = ${contractId} WHERE id = ${twin}`,
      ),
    ).rejects.toThrow();
  });

  it("refuses a project on another site or a contract link to a foreign project", async () => {
    const a = await approved(manager);
    const b = await approved(manager);
    // A project for contract A on contract B's site.
    await expect(
      db.execute(sql`
        INSERT INTO projects.project (id, number, title, client_id, building_id, sales_contract_id, created_by, updated_by)
        VALUES (${newId()}, 'PRJ-9901', 'X', ${b.clientId}, ${b.buildingId}, ${a.contractId}, ${admin.userId}, ${admin.userId})`),
    ).rejects.toMatchObject({
      cause: expect.objectContaining({ message: expect.stringMatching(/sales contract's site/) }),
    });
    // Contract B pointing at a project made by hand.
    const { id: handMade } = await createProject(db, admin, {
      title: "By hand",
      clientId: b.clientId,
      buildingId: b.buildingId,
    });
    await expect(
      db.execute(
        sql`UPDATE sales.sales_contract SET project_id = ${handMade} WHERE id = ${b.contractId}`,
      ),
    ).rejects.toThrow();
    // A hand-made project's event carries no contract and is ignored.
    const [created] = await jobs(handMade, "projects.project.created.v1");
    expect(await linkProjectHandler(db)(created!)).toBe("not_from_sales");
  });

  it("skips with an audit row and a bell when the approver cannot manage projects", async () => {
    const { opportunityId, offerId, contractId } = await approved(salesApprover);
    const [job] = await jobs(offerId, "sales.offer.approved.v1");
    expect(await projectFromOfferHandler(db)(job!)).toBe("not_allowed");
    const { rows } = await db.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM projects.project WHERE sales_contract_id = ${contractId}`,
    );
    expect(rows[0]!.n).toBe(0);
    const skips = await db.execute<{ after: { reason: string } }>(
      sql`SELECT after FROM audit.audit_log WHERE entity_id = ${contractId} AND action = 'projects.project.skip'`,
    );
    expect(skips.rows).toEqual([
      expect.objectContaining({
        after: expect.objectContaining({ reason: "approver_not_allowed" }),
      }),
    ]);
    expect((await listMyNotifications(db, salesApprover)).items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          template: "sales.offer.no_project",
          data: expect.objectContaining({ opportunityId }),
        }),
      ]),
    );
  });

  it("needs every task right, ignores a cancelled contract and reads the site from the records", async () => {
    const { contractId, buildingId } = await approved(manager);
    const reader = systemActor("worker:test", ["projects.read", "sales.read"], {
      requestId: newId(),
    });
    const contract = (await getContractForProject(db, reader, { id: contractId }))!;
    expect(contract).toMatchObject({
      approvedBy: manager.userId,
      buildingId,
      status: "awaiting_registration",
    });
    // Manages projects but cannot write tasks: nothing is made.
    const noWrite = systemActor("worker:test", ["projects.manage", "projects.task.work"], {
      requestId: newId(),
      onBehalfOf: manager.userId,
    });
    expect(await createProjectFromOffer(db, reader, noWrite, { eventId: newId(), contract })).toBe(
      "not_allowed",
    );
    // A contract cancelled before the job ran gets no project.
    expect(
      await createProjectFromOffer(db, reader, manager, {
        eventId: newId(),
        contract: { ...contract, status: "cancelled" },
      }),
    ).toBe("cancelled");
    // The event's own fields are not trusted: an unknown contract is ignored.
    expect(
      await projectFromOfferHandler(db)({
        data: { eventId: newId(), payload: { contractId: newId(), buildingId } },
      }),
    ).toBe("no_contract");
  });

  it("links only for a worker with the right, and reads only with sales.read", async () => {
    const reader = systemActor("worker:test", ["sales.read"], { requestId: newId() });
    await expect(
      linkContractProject(db, reader, { eventId: newId(), payload: { projectId: newId() } }),
    ).rejects.toBeInstanceOf(Forbidden);
    const nobody = actor(seller.userId, "sales", ["register.read"]);
    await expect(describeSalesContracts(db, nobody, [newId()])).rejects.toBeInstanceOf(Forbidden);
  });
});
