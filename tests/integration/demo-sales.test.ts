import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { demoIdno } from "../../scripts/seed/demo-register";
import { seedDemoSales } from "../../scripts/seed/demo-sales";
import { vatPolicy } from "../../src/composition";
import { createFakeStorage } from "../../src/integrations/s3/fake";
import { syncCatalog } from "../../src/modules/identity";
import { createBuilding, createClient, createElevator } from "../../src/modules/register";
import { PERMISSION_CODES, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/* M6 phase 8: the demo sales load through the real services, once. */
describeWithDb("demo sales seed", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    admin = {
      kind: "user",
      userId: await createUser(db, { role: "global_admin" }),
      role: "global_admin",
      permissions: new Set(PERMISSION_CODES),
      requestId: newId(),
    };
    for (let i = 0; i < 5; i++) {
      const { id: clientId } = await createClient(db, admin, {
        legalName: `Demo Sales Client ${i} SRL`,
        legalAddress: "str. Demo 1, Chișinău",
        idno: demoIdno(8500 + i),
        documentLocale: "ro",
      });
      const { id: buildingId } = await createBuilding(db, admin, {
        clientId,
        type: "residential",
        addressLine: `str. Demo ${i}`,
      });
      await createElevator(db, admin, { buildingId, entrance: "1" });
    }
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("adds opportunities in every column, an offer to approve and a won contract, once", async () => {
    const deps = { storage: createFakeStorage(), vat: vatPolicy };
    const first = await seedDemoSales(db, admin, deps);
    expect(first).toEqual({ skipped: false, opportunities: 7, offers: 2 });
    const stages = await db.execute<{ stage: string }>(
      sql`SELECT stage FROM sales.opportunity ORDER BY stage`,
    );
    expect(stages.rows.map((r) => r.stage)).toEqual([
      "lead",
      "lead",
      "lost",
      "offer",
      "qualified",
      "specification",
      "won",
    ]);
    const offers = await db.execute<{ status: string }>(
      sql`SELECT status FROM sales.offer ORDER BY status`,
    );
    expect(offers.rows.map((r) => r.status)).toEqual(["approved", "submitted"]);
    const milestones = await db.execute<{ total: string; gross: string }>(
      sql`SELECT sum(m.amount_bani)::text AS total, max(o.gross_bani)::text AS gross
          FROM sales.contract_milestone m
          JOIN sales.sales_contract c ON c.id = m.contract_id
          JOIN sales.offer o ON o.id = c.offer_id`,
    );
    expect(milestones.rows[0]!.total).toBe(milestones.rows[0]!.gross);
    expect((await seedDemoSales(db, admin, deps)).skipped).toBe(true);
  });
});
