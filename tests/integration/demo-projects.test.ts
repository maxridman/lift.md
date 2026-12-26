import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { demoIdno } from "../../scripts/seed/demo-register";
import { seedDemoProjects } from "../../scripts/seed/demo-projects";
import { syncCatalog } from "../../src/modules/identity";
import { createBuilding, createClient, createElevator } from "../../src/modules/register";
import { PERMISSION_CODES, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/* M4 phase 8: the demo projects load through the real services, once. */
describeWithDb("demo projects seed", () => {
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
    for (let i = 0; i < 3; i++) {
      const { id: clientId } = await createClient(db, admin, {
        legalName: `Demo Seed Client ${i} SRL`,
        legalAddress: "str. Demo 1, Chișinău",
        idno: demoIdno(8400 + i),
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

  it("adds projects, tasks, suppliers and requests in every open status, once", async () => {
    const first = await seedDemoProjects(db, admin);
    expect(first).toEqual({ skipped: false, projects: 3, tasks: 15, suppliers: 2, requests: 7 });
    const statuses = await db.execute<{ status: string }>(
      sql`SELECT status FROM procurement.purchase_request ORDER BY status`,
    );
    expect(statuses.rows.map((r) => r.status)).toEqual([
      "new",
      "new",
      "ordered",
      "ordered",
      "ordered",
      "partially_received",
      "received",
    ]);
    const stages = await db.execute<{ current_stage: string }>(
      sql`SELECT current_stage FROM projects.project ORDER BY current_stage`,
    );
    expect(stages.rows.map((r) => r.current_stage)).toEqual([
      "configuration",
      "ordering",
      "procurement",
    ]);
    expect((await seedDemoProjects(db, admin)).skipped).toBe(true);
  });
});
