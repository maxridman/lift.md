/**
 * One-shot migration runner (the `migrate` container in production).
 * Applies drizzle/ in order, then writes the permission catalog from code
 * into the database (identity syncCatalog), in one transaction, then installs
 * or upgrades pg-boss and its queues (platform/jobs). Re-running is a no-op.
 */
import path from "node:path";

import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

import { syncCatalog } from "../src/modules/identity/db/catalog-seed";
import { parseServerEnv } from "../src/platform/env/env";
import { installJobs } from "../src/platform/jobs/jobs";
import { QUEUES } from "../src/worker/queues";

export async function runMigrations(databaseUrl: string): Promise<void> {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query("SET lock_timeout = '5s'");
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: path.resolve(import.meta.dirname, "../drizzle") });
    await db.transaction((tx) => syncCatalog(tx));
  } finally {
    await client.end();
  }
  await installJobs(databaseUrl, QUEUES);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const env = parseServerEnv(process.env);
  runMigrations(env.DATABASE_URL)
    .then(() => console.log("migrations applied"))
    .catch((error: unknown) => {
      console.error("migration failed:", error instanceof Error ? error.message : error);
      process.exit(1);
    });
}
