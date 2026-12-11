import { Client } from "pg";

import { runMigrations } from "../../scripts/migrate";
import { checkHealth } from "../../src/platform/health/health";
import { createTempDatabase, describeWithDb } from "./db";

describeWithDb("migrations on an empty database", () => {
  let db: Awaited<ReturnType<typeof createTempDatabase>>;

  beforeAll(async () => {
    db = await createTempDatabase();
  });

  afterAll(async () => {
    await db?.drop();
  });

  it("apply cleanly, and a second run is a no-op", async () => {
    await runMigrations(db.url);
    await runMigrations(db.url);

    const client = new Client({ connectionString: db.url });
    await client.connect();
    const { rows } = await client.query<{ extname: string }>(
      "SELECT extname FROM pg_extension WHERE extname = ANY($1) ORDER BY extname",
      [["btree_gist", "citext", "pg_trgm"]],
    );
    const { rows: applied } = await client.query<{ count: string }>(
      "SELECT count(*) FROM drizzle.__drizzle_migrations",
    );
    await client.end();

    expect(rows.map((row) => row.extname)).toEqual(["btree_gist", "citext", "pg_trgm"]);
    expect(Number(applied[0]?.count)).toBe(1);
  });

  it("reports healthy against the live database", async () => {
    const client = new Client({ connectionString: db.url });
    await client.connect();
    const result = await checkHealth({
      database: async () => (await client.query("SELECT 1")).rowCount === 1,
    });
    await client.end();
    expect(result.httpStatus).toBe(200);
  });
});
