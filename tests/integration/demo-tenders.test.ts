import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { seedDemoTenders } from "../../scripts/seed/demo-tenders";
import { syncCatalog } from "../../src/modules/identity";
import { PERMISSION_CODES, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/* Demo tenders (ADR-095): the MTender samples load through the real sync, once. */
describeWithDb("demo tenders seed", () => {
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
    await pool?.end();
    await database?.drop();
  });

  it("keeps the matching samples with one decision of each kind, once", async () => {
    expect(await seedDemoTenders(db, admin)).toEqual({
      skipped: false,
      kept: 7,
      participating: 1,
      declined: 1,
    });
    const decisions = (
      await db.execute<{ decision: string; n: number }>(
        sql`SELECT decision, count(*)::int AS n FROM tenders.tender GROUP BY decision ORDER BY decision`,
      )
    ).rows;
    expect(decisions).toEqual([
      { decision: "declined", n: 1 },
      { decision: "participate", n: 1 },
      { decision: "suggested", n: 5 },
    ]);
    expect(await seedDemoTenders(db, admin)).toEqual({ skipped: true });
  });
});
