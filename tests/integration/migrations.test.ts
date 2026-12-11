import { readFileSync } from "node:fs";
import path from "node:path";

import { Client } from "pg";

import { runMigrations } from "../../scripts/migrate";
import { checkHealth } from "../../src/platform/health/health";
import { createTempDatabase, describeWithDb } from "./db";

/** Schemas M1 creates, one per module plus platform (docs/DATABASE.md section 9). */
const MODULE_SCHEMAS = [
  "audit",
  "documents",
  "identity",
  "notifications",
  "platform",
  "register",
  "servicing",
];

function journalEntries(): number {
  const journal = JSON.parse(
    readFileSync(path.resolve(import.meta.dirname, "../../drizzle/meta/_journal.json"), "utf8"),
  ) as { entries: unknown[] };
  return journal.entries.length;
}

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
      [["btree_gist", "citext", "pg_trgm", "pgcrypto"]],
    );
    const { rows: schemas } = await client.query<{ nspname: string }>(
      "SELECT nspname FROM pg_namespace WHERE nspname = ANY($1) ORDER BY nspname",
      [MODULE_SCHEMAS],
    );
    const { rows: applied } = await client.query<{ count: string }>(
      "SELECT count(*) FROM drizzle.__drizzle_migrations",
    );
    await client.end();

    expect(rows.map((row) => row.extname)).toEqual(["btree_gist", "citext", "pg_trgm", "pgcrypto"]);
    expect(schemas.map((row) => row.nspname)).toEqual([...MODULE_SCHEMAS].sort());
    expect(Number(applied[0]?.count)).toBe(journalEntries());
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
