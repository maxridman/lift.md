import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { demoRegister } from "../../scripts/seed/demo-register";
import { seedDemoReporting } from "../../scripts/seed/demo-reporting";
import { statementParsers } from "../../src/composition";
import { createFakeStorage } from "../../src/integrations/s3/fake";
import { syncCatalog } from "../../src/modules/identity";
import { getStartFigures } from "../../src/modules/reporting";
import { PERMISSION_CODES, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/* M7 phase 8: demo bank lines load through the real import, once, and feed the overview. */
describeWithDb("demo reporting seed", () => {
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
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("imports last month's statement, gives the expenses a category, refreshes, once", async () => {
    const deps = {
      storage: createFakeStorage(),
      parsers: statementParsers,
      register: demoRegister(1),
      today: "2026-12-13",
    };
    const first = await seedDemoReporting(db, admin, deps);
    expect(first).toMatchObject({ skipped: false, categorized: 4, month: "2026-11" });
    expect(first.lines).toBeGreaterThan(20);

    const overview = await getStartFigures(db, admin, {
      now: () => new Date("2026-12-13T10:00:00Z"),
    });
    const spending = overview.creditors.lastMonthSpending;
    expect(spending?.month.slice(0, 7)).toBe("2026-11");
    expect(spending?.byCategory.map((c) => c.categoryKey).sort()).toEqual([
      "bank_fees",
      "rent_utilities",
      "suppliers",
      "transport_fuel",
    ]);

    const again = await seedDemoReporting(db, admin, deps);
    expect(again.skipped).toBe(true);
  });
});
