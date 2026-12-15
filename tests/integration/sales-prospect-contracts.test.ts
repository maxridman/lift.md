import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { demoIdno } from "../../scripts/seed/demo-register";
import { vatPolicy } from "../../src/composition";
import { syncCatalog } from "../../src/modules/identity";
import { createBuilding, createClient } from "../../src/modules/register";
import {
  addElevatorSpec,
  approveOffer,
  createLead,
  createManualContract,
  describeMilestones,
  draftOffer,
  getOpportunity,
  getSalesContract,
  listOffers,
  qualifyOpportunity,
  submitOffer,
  updateOfferDraft,
} from "../../src/modules/sales";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * CRM revision 2 PR E (ADR-082): an offer for a prospect (no client yet),
 * approved once sales adds the client; a sales contract made by hand,
 * registered at once with milestones that add up; the contract page's data.
 */
describeWithDb("prospect offers and contracts made by hand", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let seller: UserActor;
  let manager: UserActor;
  let legal: UserActor;
  let n = 0;
  const t0 = new Date("2026-12-15T09:00:00Z");
  const deps = { now: () => t0, vat: vatPolicy };
  const SALES: PermissionCode[] = [
    "register.read",
    "sales.read",
    "sales.write",
    "identity.self.manage",
  ];
  const MANAGER: PermissionCode[] = [...SALES, "sales.offer.approve", "sales.contract.read"];
  const LEGAL: PermissionCode[] = [
    "register.read",
    "register.contract.write",
    "sales.contract.read",
    "sales.contract.register",
    "identity.self.manage",
  ];
  const actor = (userId: string, role: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role,
    permissions: new Set(perms),
    requestId: newId(),
  });
  const site = async (type: "residential" | "commercial") => {
    n += 1;
    const { id: clientId } = await createClient(db, admin, {
      legalName: `Prospect Client ${n} SRL`,
      legalAddress: "str. Test 1, Chișinău",
      idno: demoIdno(8200 + n),
      documentLocale: "ro",
    });
    const { id: buildingId } = await createBuilding(db, admin, {
      clientId,
      type,
      addressLine: `str. Prospect ${n}`,
    });
    return { clientId, buildingId };
  };
  const prospectLead = async () => {
    const { id } = await createLead(
      db,
      seller,
      { prospectName: `Asociația ${n}`, prospectPhone: "069000001", source: "phone" },
      deps,
    );
    await addElevatorSpec(db, seller, { opportunityId: id, quantity: 1, kind: "passenger" }, deps);
    return id;
  };
  const LINE = {
    description: "Elevator 630 kg",
    quantity: "1",
    unit: "pcs",
    unitPriceBani: 40_000_000n,
  };
  const advance = (amountBani: bigint) => ({
    label: "Avans",
    amountBani,
    dueKind: "signing" as const,
  });

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    admin = actor(await createUser(db, { role: "admin" }), "admin", PERMISSION_CODES);
    seller = actor(await createUser(db, { role: "sales" }), "sales", SALES);
    manager = actor(await createUser(db, { role: "management" }), "management", MANAGER);
    legal = actor(await createUser(db, { role: "legal" }), "legal", LEGAL);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("offers to a prospect, then approves once the client is added", async () => {
    const opportunityId = await prospectLead();
    await expect(draftOffer(db, seller, { opportunityId }, deps)).rejects.toMatchObject({
      code: "building_type_required",
    });
    const { id } = await draftOffer(
      db,
      seller,
      { opportunityId, buildingType: "residential", documentLocale: "ru" },
      deps,
    );
    await updateOfferDraft(db, seller, { id, revision: 1, lines: [LINE] }, deps);
    const { grossBani } = await submitOffer(db, seller, { id, revision: 2 }, deps);
    // Residential: VAT-free.
    expect(grossBani).toBe(40_000_000n);
    const lead = await getOpportunity(db, seller, { id: opportunityId });
    expect(lead).toMatchObject({ stage: "offer", clientId: null });
    const [offer] = await listOffers(db, seller, { opportunityId });
    expect(offer).toMatchObject({ buildingType: "residential", documentLocale: "ru" });

    await expect(
      approveOffer(db, manager, { id, milestones: [advance(grossBani)] }, deps),
    ).rejects.toMatchObject({ code: "client_required" });

    // Sales adds the client in place: the opportunity stays in Offer.
    const { clientId, buildingId } = await site("residential");
    await qualifyOpportunity(
      db,
      seller,
      { id: opportunityId, version: lead.version, clientId, buildingId },
      deps,
    );
    expect(await getOpportunity(db, seller, { id: opportunityId })).toMatchObject({
      stage: "offer",
      clientId,
    });
    const { contractId } = await approveOffer(
      db,
      manager,
      { id, milestones: [advance(grossBani)] },
      deps,
    );
    expect(await getOpportunity(db, seller, { id: opportunityId })).toMatchObject({ stage: "won" });
    const page = await getSalesContract(db, manager, { id: contractId });
    expect(page.contract).toMatchObject({ origin: "offer", clientId, opportunityId });
    expect(page.milestones).toHaveLength(1);
  });

  it("refuses approval when the client's building is of another type", async () => {
    const opportunityId = await prospectLead();
    const { id } = await draftOffer(
      db,
      seller,
      { opportunityId, buildingType: "residential" },
      deps,
    );
    await updateOfferDraft(db, seller, { id, revision: 1, lines: [LINE] }, deps);
    const { grossBani } = await submitOffer(db, seller, { id, revision: 2 }, deps);
    const { clientId, buildingId } = await site("commercial");
    const { version } = await getOpportunity(db, seller, { id: opportunityId });
    await qualifyOpportunity(
      db,
      seller,
      { id: opportunityId, version, clientId, buildingId },
      deps,
    );
    await expect(
      approveOffer(db, manager, { id, milestones: [advance(grossBani)] }, deps),
    ).rejects.toMatchObject({ code: "building_type_mismatch" });
  });

  it("makes a contract by hand, registered at once, with milestones that add up", async () => {
    const { clientId, buildingId } = await site("commercial");
    const input = {
      clientId,
      buildingId,
      title: "Elevator installation, str. Prospect",
      kind: "installation" as const,
      number: "INST-2026-900",
      signedOn: "2026-12-15",
      totalGrossBani: 60_000_000n,
      milestones: [
        advance(30_000_000n),
        {
          label: "La montaj",
          amountBani: 20_000_000n,
          dueKind: "stage" as const,
          dueStage: "installation" as const,
        },
      ],
    };
    await expect(createManualContract(db, legal, input, deps)).rejects.toMatchObject({
      code: "milestones_total",
    });
    await expect(createManualContract(db, seller, input, deps)).rejects.toBeInstanceOf(Forbidden);
    // No project is made for it, so a milestone can't wait for a stage.
    await expect(
      createManualContract(
        db,
        legal,
        {
          ...input,
          milestones: [advance(30_000_000n), { ...input.milestones[1]!, amountBani: 30_000_000n }],
        },
        deps,
      ),
    ).rejects.toMatchObject({ code: "stage_needs_project" });
    const { id, registerContractId } = await createManualContract(
      db,
      legal,
      {
        ...input,
        milestones: [
          advance(30_000_000n),
          { label: "La montaj", amountBani: 30_000_000n, dueKind: "date", dueOn: "2027-03-01" },
        ],
      },
      deps,
    );
    const page = await getSalesContract(db, legal, { id });
    expect(page.contract).toMatchObject({
      origin: "manual",
      status: "registered",
      registerContractId,
      offerNumber: null,
      opportunityId: null,
      title: "Elevator installation, str. Prospect",
    });
    expect(page.milestones.map((m) => [m.label, m.amountBani])).toEqual([
      ["Avans", 30_000_000n],
      ["La montaj", 30_000_000n],
    ]);
    // The statement page names the milestone and its contract.
    const [named] = await describeMilestones(db, legal, { ids: [page.milestones[0]!.id] });
    expect(named).toMatchObject({ contractId: id, label: "Avans" });
    // Registration is set once; the database keeps the origin.
    await expect(
      db.execute(sql`UPDATE sales.sales_contract SET origin = 'offer' WHERE id = ${id}`),
    ).rejects.toThrow();
    const events = await db.execute<{ event_type: string }>(
      sql`SELECT event_type FROM platform.outbox WHERE aggregate_id = ${id}`,
    );
    expect(events.rows.map((r) => r.event_type)).toContain("sales.contract.registered.v1");
  });

  it("wins an open lead with a contract made by hand", async () => {
    const opportunityId = await prospectLead();
    const { clientId, buildingId } = await site("residential");
    const input = {
      clientId,
      buildingId,
      title: "Supply of a cabin",
      kind: "supply" as const,
      number: "SUP-2026-901",
      signedOn: "2026-12-15",
      totalGrossBani: 10_000_000n,
      milestones: [advance(10_000_000n)],
      opportunityId,
    };
    // Linking a lead also needs sales.write.
    await expect(createManualContract(db, legal, input, deps)).rejects.toBeInstanceOf(Forbidden);
    const both = actor(legal.userId, "legal", [...LEGAL, "sales.read", "sales.write"]);
    const { id } = await createManualContract(db, both, input, deps);
    expect(await getOpportunity(db, seller, { id: opportunityId })).toMatchObject({
      stage: "won",
      clientId,
      buildingId,
    });
    expect((await getSalesContract(db, both, { id })).contract.opportunityId).toBe(opportunityId);
  });
});
