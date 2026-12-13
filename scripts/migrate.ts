/**
 * One-shot migration runner (the `migrate` container in production).
 * Applies drizzle/ in order, then writes the permission catalog from code
 * into the database (identity syncCatalog), in one transaction, then installs
 * or upgrades pg-boss and its queues (platform/jobs). Re-running is a no-op.
 *
 * Runs as the owner: DATABASE_MIGRATE_URL when set (production, where app and
 * worker connect as the app login in DATABASE_URL), else DATABASE_URL. With
 * DATABASE_APP_PASSWORD set it also creates the app login or sets its password
 * (platform/db/app-login), so rotating it is a variable change and a redeploy.
 */
import path from "node:path";

import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

import { type AppLogin, ensureAppLogin } from "../src/platform/db/app-login";
import { syncCatalog } from "../src/modules/identity/db/catalog-seed";
import { parseServerEnv } from "../src/platform/env/env";
import { installJobs } from "../src/platform/jobs/jobs";
import { QUEUES } from "../src/worker/queues";

export async function runMigrations(databaseUrl: string, appLogin?: AppLogin): Promise<void> {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query("SET lock_timeout = '5s'");
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: path.resolve(import.meta.dirname, "../drizzle") });
    await db.transaction((tx) => syncCatalog(tx));
    if (appLogin) await ensureAppLogin(client, appLogin);
  } finally {
    await client.end();
  }
  await installJobs(databaseUrl, QUEUES);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const env = parseServerEnv(process.env);
  const appLogin = env.DATABASE_APP_PASSWORD
    ? { login: env.DATABASE_APP_LOGIN, password: env.DATABASE_APP_PASSWORD }
    : undefined;
  runMigrations(env.DATABASE_MIGRATE_URL ?? env.DATABASE_URL, appLogin)
    .then(() => console.log("migrations applied"))
    .catch((error: unknown) => {
      console.error("migration failed:", error instanceof Error ? error.message : error);
      process.exit(1);
    });
}
