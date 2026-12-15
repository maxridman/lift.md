import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { demoIdno } from "../../scripts/seed/demo-register";
import { syncCatalog } from "../../src/modules/identity";
import { createBuilding, createClient, createClientWithBuilding } from "../../src/modules/register";
import {
  addElevatorSpec,
  createLead,
  getBoard,
  getOpportunity,
  listClientOpportunities,
  listOpportunityHistory,
  markLost,
  moveOpportunity,
  qualifyOpportunity,
  reopenOpportunity,
  updateOpportunity,
} from "../../src/modules/sales";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * M6 phase 1 (plan row 1, acceptance 1 at service level): leads and
 * opportunities move across the sales board; qualified needs a client and a
 * building of that client; won only through approval; every change is
 * audited and lands in the opportunity history.
 */
describeWithDb("sales opportunities", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let seller: UserActor;
  let admin: UserActor;
  let legalUser: string;
  let clientId: string;
  let buildingId: string;
  let otherBuildingId: string;
  let n = 0;
  const t0 = new Date("2026-12-13T09:00:00Z");
  const deps = { now: () => t0 };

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
  const column = async (stage: string) =>
    (await getBoard(db, seller, {}, deps))
      .filter((o) => o.stage === stage)
      .sort((a, b) => a.position - b.position)
      .map((o) => o.title);

  async function client() {
    n += 1;
    const { id } = await createClient(db, admin, {
      legalName: `Sales Client ${n} SRL`,
      legalAddress: "str. Test 1, Chișinău",
      idno: demoIdno(7500 + n),
      documentLocale: "ro",
    });
    const { id: b } = await createBuilding(db, admin, {
      clientId: id,
      type: "residential",
      addressLine: `str. Vânzări ${n}`,
    });
    return { clientId: id, buildingId: b };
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
    legalUser = await createUser(db, { role: "legal" });
    ({ clientId, buildingId } = await client());
    ({ buildingId: otherBuildingId } = await client());
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("creates a numbered lead for a prospect at the end of Lead, with audit and history", async () => {
    const { id, number } = await createLead(
      db,
      seller,
      {
        title: "Block on Dacia 12",
        prospectName: "Asociația Dacia 12",
        prospectPhone: "+373 69 123 456",
        source: "phone",
        estimatedBani: "45000000",
      },
      deps,
    );
    expect(number).toMatch(/^OP-\d{4}$/);
    const o = await getOpportunity(db, seller, { id });
    expect(o).toMatchObject({
      stage: "lead",
      position: 0,
      ownerId: seller.userId,
      prospectPhone: "+37369123456",
      estimatedBani: 45_000_000n,
      clientId: null,
      version: 1,
    });
    expect(await audit(id)).toEqual(["sales.opportunity.create"]);
    expect(await listOpportunityHistory(db, seller, { id })).toMatchObject([
      { type: "opportunity.created", actorId: seller.userId, data: { number } },
    ]);
  });

  it("refuses a lead with nobody, a building of another client and an owner outside sales", async () => {
    await expect(createLead(db, seller, { title: "Nobody", source: "phone" })).rejects.toThrow();
    await expect(
      createLead(db, seller, {
        title: "Wrong",
        clientId,
        buildingId: otherBuildingId,
        source: "phone",
      }),
    ).rejects.toMatchObject({ code: "building_not_of_client" });
    await expect(
      createLead(db, seller, {
        title: "Wrong",
        prospectName: "X",
        prospectPhone: "069000000",
        source: "phone",
        ownerId: legalUser,
      }),
    ).rejects.toMatchObject({ code: "owner_no_access" });
    // The database holds the building rule too.
    const raw = await db
      .execute(
        sql`INSERT INTO sales.opportunity (id, number, title, position, client_id, building_id, owner_id, created_by, updated_by)
            VALUES (${newId()}, 'OP-9999', 'Raw', 0, ${clientId}, ${otherBuildingId}, ${seller.userId}, ${seller.userId}, ${seller.userId})`,
      )
      .catch((e: unknown) => e);
    expect(String((raw as { cause?: Error }).cause?.message)).toMatch(/another client/);
  });

  it("qualifies a lead with a client's building; a prospect can't pass Lead without one", async () => {
    const { id } = await createLead(
      db,
      seller,
      { title: "Qualify me", prospectName: "P", prospectPhone: "069000000", source: "phone" },
      deps,
    );
    await expect(
      moveOpportunity(db, seller, { id, from: "lead", stage: "qualified", position: 0 }),
    ).rejects.toMatchObject({ code: "client_required" });
    await expect(
      qualifyOpportunity(db, seller, { id, version: 1, clientId, buildingId: otherBuildingId }),
    ).rejects.toMatchObject({ code: "building_not_of_client" });
    await qualifyOpportunity(db, seller, { id, version: 1, clientId, buildingId }, deps);
    expect(await getOpportunity(db, seller, { id })).toMatchObject({
      stage: "qualified",
      clientId,
      buildingId,
      version: 2,
    });
    await expect(
      qualifyOpportunity(db, seller, { id, version: 2, clientId, buildingId }),
    ).rejects.toMatchObject({ code: "not_a_lead" });
    // A qualified opportunity keeps a client.
    await expect(
      updateOpportunity(db, seller, {
        id,
        version: 2,
        title: "No client",
        prospectName: "P",
        prospectPhone: "069000000",
        source: "phone",
      }),
    ).rejects.toMatchObject({ code: "client_required" });
    expect(await audit(id)).toEqual(["sales.opportunity.create", "sales.opportunity.qualify"]);
    expect(await listClientOpportunities(db, seller, { clientId })).toEqual(
      expect.arrayContaining([expect.objectContaining({ id })]),
    );
  });

  it("Qualify > Add New Client: client, building and qualify commit together or not at all", async () => {
    // As qualifyWithNewClientAction runs them: one (idempotency key) transaction.
    const addAndQualify = (id: string, version: number, idno: string) =>
      db.transaction(async (tx) => {
        const made = await createClientWithBuilding(tx as unknown as NodePgDatabase, admin, {
          legalName: "Asociația 41",
          legalAddress: "str. Miorița 5",
          idno,
          type: "residential",
          addressLine: "str. Miorița 5",
        });
        await qualifyOpportunity(
          tx as unknown as NodePgDatabase,
          admin,
          { id, version, clientId: made.id, buildingId: made.buildingId },
          deps,
        );
        return made;
      });
    const { id } = await createLead(
      db,
      seller,
      { title: "New client", prospectName: "A41", prospectPhone: "069000000", source: "phone" },
      deps,
    );
    const idno = demoIdno(941);
    await expect(addAndQualify(id, 7, idno)).rejects.toMatchObject({
      code: "stale_opportunity",
    });
    const { rows } = await db.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM register.client WHERE idno = ${idno}`,
    );
    expect(rows[0]?.n).toBe(0);

    const made = await addAndQualify(id, 1, idno);
    expect(await getOpportunity(db, seller, { id })).toMatchObject({
      stage: "qualified",
      clientId: made.id,
      buildingId: made.buildingId,
    });
  });

  it("keeps columns dense when cards move, and refuses a stale board, Won and Lost by hand", async () => {
    const ids: string[] = [];
    for (const title of ["A", "B", "C"]) {
      const { id } = await createLead(
        db,
        seller,
        { title, clientId, buildingId, source: "existing_client" },
        deps,
      );
      // Entering Offer needs the client's elevator specification (CRM revision 2).
      await addElevatorSpec(db, seller, { opportunityId: id, quantity: 1, kind: "passenger" });
      ids.push(id);
    }
    const [a, b, c] = ids as [string, string, string];
    for (const id of ids) {
      await moveOpportunity(db, seller, { id, from: "lead", stage: "specification", position: 99 });
    }
    expect(await column("specification")).toEqual(["A", "B", "C"]);
    await moveOpportunity(db, seller, {
      id: c,
      from: "specification",
      stage: "specification",
      position: 0,
    });
    expect(await column("specification")).toEqual(["C", "A", "B"]);
    await moveOpportunity(db, seller, {
      id: a,
      from: "specification",
      stage: "offer",
      position: 0,
    });
    expect(await column("specification")).toEqual(["C", "B"]);
    expect(await column("offer")).toEqual(["A"]);
    const spec = (await getBoard(db, seller, {}, deps)).filter((o) => o.stage === "specification");
    expect(spec.map((o) => o.position).sort()).toEqual([0, 1]);

    await expect(
      moveOpportunity(db, seller, { id: b, from: "lead", stage: "offer", position: 0 }),
    ).rejects.toMatchObject({ code: "stage_changed" });
    await expect(
      moveOpportunity(db, seller, { id: b, from: "specification", stage: "won", position: 0 }),
    ).rejects.toMatchObject({ code: "won_by_approval" });
    await expect(
      moveOpportunity(db, seller, { id: b, from: "specification", stage: "lost", position: 0 }),
    ).rejects.toMatchObject({ code: "lost_needs_reason" });
    // A reorder within a column is audited but is not history.
    expect((await listOpportunityHistory(db, seller, { id: c })).map((e) => e.type)).toEqual([
      "opportunity.moved",
      "elevator_spec.added",
      "opportunity.created",
    ]);
    expect((await listOpportunityHistory(db, seller, { id: a }))[0]).toMatchObject({
      type: "opportunity.moved",
      data: { from: "specification", to: "offer" },
    });
  });

  it("loses with a reason, stays off the board after 90 days, and reopens to Qualified", async () => {
    const { id } = await createLead(
      db,
      seller,
      { title: "Lose me", clientId, buildingId, source: "referral" },
      deps,
    );
    await markLost(db, seller, { id, reason: "Chose a competitor" }, deps);
    expect(await getOpportunity(db, seller, { id })).toMatchObject({
      stage: "lost",
      lostReason: "Chose a competitor",
      closedAt: t0,
    });
    await expect(markLost(db, seller, { id, reason: "Again" })).rejects.toMatchObject({
      code: "opportunity_closed",
    });
    await expect(
      moveOpportunity(db, seller, { id, from: "lost", stage: "lead", position: 0 }),
    ).rejects.toMatchObject({ code: "opportunity_closed" });
    const later = { now: () => new Date(t0.getTime() + 91 * 86_400_000) };
    expect((await getBoard(db, seller, {}, later)).some((o) => o.id === id)).toBe(false);
    expect((await getBoard(db, seller, {}, deps)).some((o) => o.id === id)).toBe(true);

    expect(await reopenOpportunity(db, seller, { id, reason: "They came back" }, deps)).toEqual({
      stage: "qualified",
    });
    expect(await getOpportunity(db, seller, { id })).toMatchObject({
      lostReason: null,
      closedAt: null,
    });
    await expect(reopenOpportunity(db, seller, { id, reason: "Twice" })).rejects.toMatchObject({
      code: "not_lost",
    });
    expect(await audit(id)).toEqual([
      "sales.opportunity.create",
      "sales.opportunity.lose",
      "sales.opportunity.reopen",
    ]);
  });

  it("edits details with the version seen and records which fields changed", async () => {
    const { id } = await createLead(
      db,
      seller,
      { title: "Edit me", prospectName: "P", prospectPhone: "069000000", source: "phone" },
      deps,
    );
    await updateOpportunity(
      db,
      seller,
      {
        id,
        version: 1,
        title: "Edited",
        prospectName: "P",
        prospectPhone: "069000000",
        source: "phone",
        estimatedBani: 100,
        notes: "Call Monday",
      },
      deps,
    );
    await expect(
      updateOpportunity(db, seller, {
        id,
        version: 1,
        title: "Stale",
        prospectName: "P",
        prospectPhone: "069000000",
        source: "phone",
      }),
    ).rejects.toMatchObject({ code: "stale_opportunity" });
    const [last] = await listOpportunityHistory(db, seller, { id });
    expect(last).toMatchObject({ type: "opportunity.updated" });
    expect((last!.data as { fields: string[] }).fields.sort()).toEqual(
      ["estimatedBani", "notes", "title"].sort(),
    );
  });

  it("finds cards by number, title or prospect and by owner", async () => {
    const { number } = await createLead(
      db,
      seller,
      {
        title: "Searchable",
        prospectName: "Unique Prospect 100%",
        prospectPhone: "069000000",
        source: "phone",
      },
      deps,
    );
    expect((await getBoard(db, seller, { q: number }, deps)).map((o) => o.title)).toEqual([
      "Searchable",
    ]);
    expect((await getBoard(db, seller, { q: "prospect 100%" }, deps)).length).toBe(1);
    expect(await getBoard(db, seller, { ownerId: admin.userId }, deps)).toEqual([]);
  });

  it("keeps history append only and refuses people without sales rights", async () => {
    const { id } = await createLead(
      db,
      seller,
      { title: "History", prospectName: "P", prospectPhone: "069000000", source: "phone" },
      deps,
    );
    const changed = await db
      .execute(sql`UPDATE sales.opportunity_event SET type = 'x.y.z' WHERE opportunity_id = ${id}`)
      .catch((e: unknown) => e);
    expect(String((changed as { cause?: Error }).cause?.message)).toMatch(/append only/);
    const reader = actor(legalUser, "legal", ["sales.read"]);
    await expect(getBoard(db, reader, {}, deps)).resolves.toBeDefined();
    await expect(
      createLead(db, reader, {
        title: "No",
        prospectName: "P",
        prospectPhone: "069000000",
        source: "phone",
      }),
    ).rejects.toBeInstanceOf(Forbidden);
    const nobody = actor(legalUser, "legal", []);
    await expect(getOpportunity(db, nobody, { id })).rejects.toBeInstanceOf(Forbidden);
  });
});
