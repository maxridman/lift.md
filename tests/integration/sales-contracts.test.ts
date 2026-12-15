import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { prepaymentPolicy } from "../../src/composition";
import { syncCatalog } from "../../src/modules/identity";
import { listMyNotifications } from "../../src/modules/notifications";
import {
  advanceStage,
  createFakeCrew,
  getBoard,
  listProjectHistory,
} from "../../src/modules/projects";
import { attachElevatorToContract, createElevator, getContract } from "../../src/modules/register";
import {
  listMilestones,
  listOffers,
  listOpportunityHistory,
  listSalesContracts,
  registerContract,
} from "../../src/modules/sales";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import {
  contractRegisteredHandler,
  linkProjectHandler,
  milestonesDueHandler,
  projectFromOfferHandler,
} from "../../src/worker/handlers/sales";
import { createUser } from "../factories/identity";
import { approvedOffer } from "../factories/sales";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * M6 phase 7 (plan row 7, acceptance 4): Legal registers an approved offer's
 * contract as a register contract (a taken number is a 409), which is never
 * billed monthly; registration and completed project stages make payment
 * milestones due once, with a bell to accounting.
 */
describeWithDb("sales contract registration and milestones", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let seller: UserActor;
  let manager: UserActor;
  let lawyer: UserActor;
  let accountant: UserActor;
  let n = 0;
  const t0 = new Date("2026-12-13T09:00:00Z");
  const APPROVER: PermissionCode[] = [
    "register.read",
    "sales.read",
    "sales.write",
    "sales.offer.approve",
  ];
  const LEGAL: PermissionCode[] = [
    "register.read",
    "register.contract.write",
    "projects.read",
    "sales.read",
    "sales.contract.read",
    "sales.contract.register",
  ];

  const actor = (userId: string, role: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role,
    permissions: new Set(perms),
    requestId: newId(),
  });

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

  /** An approved offer whose project the worker has made and linked. */
  async function withProject(milestones?: Parameters<typeof approvedOffer>[2]["milestones"]) {
    const offer = await approvedOffer(
      db,
      { admin, seller, approver: manager },
      { n: ++n, now: t0, milestones },
    );
    const [approved] = await jobs(offer.offerId, "sales.offer.approved.v1");
    expect(await projectFromOfferHandler(db)(approved!)).toBe("created");
    const { rows } = await db.execute<{ id: string }>(
      sql`SELECT id FROM projects.project WHERE sales_contract_id = ${offer.contractId}`,
    );
    const projectId = rows[0]!.id;
    const [created] = await jobs(projectId, "projects.project.created.v1");
    expect(await linkProjectHandler(db)(created!)).toBe("linked");
    return { ...offer, projectId };
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    admin = actor(await createUser(db, { role: "admin" }), "admin", PERMISSION_CODES);
    seller = actor(await createUser(db, { role: "sales" }), "sales", [
      "register.read",
      "sales.read",
      "sales.write",
    ]);
    manager = actor(await createUser(db, { role: "management" }), "management", APPROVER);
    lawyer = actor(await createUser(db, { role: "legal" }), "legal", LEGAL);
    accountant = actor(await createUser(db, { role: "accounting" }), "accounting", [
      "billing.read",
      "sales.contract.read",
      "identity.self.manage",
    ]);
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("registers once as an installation contract that is never billed monthly; a taken number is 409", async () => {
    const a = await withProject();
    const b = await withProject();
    const { registerContractId } = await registerContract(
      db,
      lawyer,
      { id: a.contractId, number: "INST-2026-001", signedOn: "2026-12-14" },
      { now: () => t0 },
    );
    expect(await getContract(db, admin, registerContractId)).toMatchObject({
      kind: "installation",
      number: "INST-2026-001",
    });
    await expect(
      registerContract(db, lawyer, { id: a.contractId, number: "X-1", signedOn: "2026-12-14" }),
    ).rejects.toMatchObject({ code: "contract_not_awaiting" });
    await expect(
      registerContract(db, lawyer, {
        id: b.contractId,
        number: "INST-2026-001",
        signedOn: "2026-12-14",
      }),
    ).rejects.toMatchObject({ status: 409 });
    // b still waits after the refused number.
    const waiting = await listSalesContracts(db, lawyer, { status: "awaiting_registration" });
    expect(waiting.map((c) => c.id)).toContain(b.contractId);
    const registered = await listSalesContracts(db, lawyer, { status: "registered" });
    expect(registered.find((c) => c.id === a.contractId)).toMatchObject({
      registerContractId,
      offerNumber: a.offerNumber,
      projectId: a.projectId,
    });
    const history = await listOpportunityHistory(db, seller, { id: a.opportunityId });
    expect(history.map((e) => e.type)).toContain("contract.registered");

    // No elevator can be covered by it, in the service or the database.
    const { id: elevatorId } = await createElevator(db, admin, { buildingId: a.buildingId });
    await expect(
      attachElevatorToContract(db, admin, {
        contractId: registerContractId,
        elevatorId,
        coverageFrom: "2026-12-14",
      }),
    ).rejects.toMatchObject({ code: "contract_not_servicing" });
    await expect(
      db.execute(sql`
        INSERT INTO register.contract_unit (id, contract_id, elevator_id, coverage)
        VALUES (${newId()}, ${registerContractId}, ${elevatorId}, '[2026-12-14,)')`),
    ).rejects.toMatchObject({
      cause: expect.objectContaining({
        message: expect.stringMatching(/only a servicing contract/),
      }),
    });
  });

  it("makes milestones due on registration and on a completed stage, once, and tells accounting", async () => {
    const p = await withProject((gross) => [
      { label: "Advance", amountBani: gross / 2n, dueKind: "signing" },
      {
        label: "Configured",
        amountBani: gross - gross / 2n - 1n,
        dueKind: "stage",
        dueStage: "configuration",
      },
      { label: "Rest", amountBani: 1n, dueKind: "date", dueOn: "2027-03-01" },
    ]);
    await registerContract(db, lawyer, {
      id: p.contractId,
      number: `INST-${n}`,
      signedOn: "2026-12-14",
    });
    const [registered] = await jobs(p.contractId, "sales.contract.registered.v1");
    expect(registered!.data.payload).toMatchObject({ offerNumber: p.offerNumber });

    // The project learns of it and Legal's task is done.
    const toProject = contractRegisteredHandler(db);
    expect(await toProject(registered!)).toBe("recorded");
    expect(await toProject(registered!)).toBe("duplicate");
    const board = await getBoard(db, admin, { id: p.projectId });
    expect(board.find((t) => t.departmentRole === "legal")).toMatchObject({
      status: "done",
      doneBy: lawyer.userId,
    });

    const due = milestonesDueHandler(db);
    expect(await due(registered!)).toBe("marked");
    expect(await due(registered!)).toBe("duplicate");
    let list = (await listMilestones(db, accountant, { today: "2026-12-14" })).filter(
      (m) => m.contractId === p.contractId,
    );
    expect(list.map((m) => [m.label, m.due])).toEqual([
      ["Advance", true],
      ["Configured", false],
      ["Rest", false],
    ]);

    // The advance is due on signing and not paid: Configuration waits for it (ADR-080).
    const gate = { prepayment: prepaymentPolicy, crew: createFakeCrew() };
    expect(await prepaymentPolicy.prepaymentOf(db, p.contractId)).toMatchObject({ paidBani: 0n });
    await expect(
      advanceStage(db, admin, { id: p.projectId, from: "configuration" }, gate),
    ).rejects.toMatchObject({ code: "prepayment_unpaid" });
    // A project manager without the accountant's right can't push it through.
    const pm = {
      ...admin,
      permissions: new Set<PermissionCode>(["projects.read", "projects.manage"]),
    };
    await expect(
      advanceStage(db, pm, { id: p.projectId, from: "configuration", reason: "Urgent job" }, gate),
    ).rejects.toMatchObject({ code: "prepayment_override_forbidden", status: 403 });
    // Global Admin holds the accountant's right and lets it through with a reason.
    await advanceStage(
      db,
      admin,
      { id: p.projectId, from: "configuration", reason: "Advance promised by Friday" },
      gate,
    );
    const history = await listProjectHistory(db, admin, { id: p.projectId });
    expect(history.map((e) => e.type)).toContain("prepayment.overridden");
    const [stage] = await jobs(p.projectId, "projects.stage.completed.v1");
    expect(await due(stage!)).toBe("marked");
    list = (await listMilestones(db, accountant, { today: "2027-03-01" })).filter(
      (m) => m.contractId === p.contractId,
    );
    expect(list.every((m) => m.due)).toBe(true);
    // Due stays due.
    await expect(
      db.execute(
        sql`UPDATE sales.contract_milestone SET due_at = NULL WHERE contract_id = ${p.contractId}`,
      ),
    ).rejects.toMatchObject({
      cause: expect.objectContaining({
        message: expect.stringMatching(/billed milestone is fixed/),
      }),
    });
    const bells = (await listMyNotifications(db, accountant)).items.filter(
      (x) => x.template === "sales.milestone.due",
    );
    expect(bells.length).toBeGreaterThanOrEqual(2);
    const [offer] = await listOffers(db, seller, { opportunityId: p.opportunityId });
    expect(offer!.contract!.status).toBe("registered");
  });

  it("needs the right permissions", async () => {
    const p = await approvedOffer(db, { admin, seller, approver: manager }, { n: ++n, now: t0 });
    const input = { id: p.contractId, number: "Y", signedOn: "2026-12-14" };
    const noRegisterWrite = actor(lawyer.userId, "legal", ["sales.contract.register"]);
    await expect(registerContract(db, noRegisterWrite, input)).rejects.toBeInstanceOf(Forbidden);
    await expect(registerContract(db, seller, input)).rejects.toBeInstanceOf(Forbidden);
    await expect(listMilestones(db, seller, { today: "2026-12-14" })).rejects.toBeInstanceOf(
      Forbidden,
    );
    await expect(listSalesContracts(db, seller)).rejects.toBeInstanceOf(Forbidden);
  });
});
