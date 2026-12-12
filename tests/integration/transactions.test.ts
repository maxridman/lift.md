import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { type Db, inTransaction } from "../../src/platform/db/transaction";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * Services compose: one service may call another inside its transaction
 * (a mutation and its audit row, docs/ARCHITECTURE.md). A nested
 * inTransaction is a savepoint, so it commits only with its parent.
 */
describeWithDb("inTransaction", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: Db;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 2 });
    db = drizzle(pool);
    await db.execute(sql`CREATE TABLE platform.tx_probe (label text NOT NULL)`);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  beforeEach(async () => {
    await db.execute(sql`DELETE FROM platform.tx_probe`);
  });

  async function labels(): Promise<string[]> {
    const result = await db.execute<{ label: string }>(
      sql`SELECT label FROM platform.tx_probe ORDER BY label`,
    );
    return result.rows.map((row) => row.label);
  }

  it("commits outer and nested work together", async () => {
    await inTransaction(db, async (outer) => {
      await outer.execute(sql`INSERT INTO platform.tx_probe VALUES ('outer')`);
      await inTransaction(outer, async (inner) => {
        await inner.execute(sql`INSERT INTO platform.tx_probe VALUES ('inner')`);
      });
    });
    expect(await labels()).toEqual(["inner", "outer"]);
  });

  it("rolls the nested work back when the parent fails", async () => {
    await expect(
      inTransaction(db, async (outer) => {
        await inTransaction(outer, async (inner) => {
          await inner.execute(sql`INSERT INTO platform.tx_probe VALUES ('inner')`);
        });
        throw new Error("parent fails after the nested call returned");
      }),
    ).rejects.toThrow("parent fails");
    expect(await labels()).toEqual([]);
  });

  it("rolls back only the nested work when it fails and the parent recovers", async () => {
    await inTransaction(db, async (outer) => {
      await outer.execute(sql`INSERT INTO platform.tx_probe VALUES ('outer')`);
      await inTransaction(outer, async (inner) => {
        await inner.execute(sql`INSERT INTO platform.tx_probe VALUES ('inner')`);
        throw new Error("nested fails");
      }).catch(() => undefined);
    });
    expect(await labels()).toEqual(["outer"]);
  });
});
