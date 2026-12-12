/**
 * Creates the first administrator (docs/SECURITY.md section 1):
 *   pnpm admin:create --name "Max" --email max@lift.md [--locale ro]
 * Refused once an active admin exists. The admin receives a set-password
 * email (24 h link) through the worker; nothing secret is printed here.
 */
import { parseArgs } from "node:util";

import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createAuth } from "../src/modules/identity/auth/config";
import { createFirstAdmin } from "../src/modules/identity/service/first-admin";
import { createSecretBox, parseMasterKeys } from "../src/platform/crypto";
import { poolConfig } from "../src/platform/db";
import { parseServerEnv } from "../src/platform/env/env";

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      name: { type: "string" },
      email: { type: "string" },
      locale: { type: "string", default: "ro" },
    },
  });
  const env = parseServerEnv(process.env);
  if (!env.APP_URL || !env.BETTER_AUTH_SECRET || !env.CREDENTIALS_MASTER_KEY) {
    throw new Error("APP_URL, BETTER_AUTH_SECRET and CREDENTIALS_MASTER_KEY are required");
  }
  const pool = new Pool(poolConfig(env.DATABASE_URL));
  try {
    const db = drizzle(pool);
    const box = createSecretBox(parseMasterKeys(env.CREDENTIALS_MASTER_KEY));
    const auth = createAuth({ db, secret: env.BETTER_AUTH_SECRET, appUrl: env.APP_URL, box });
    await createFirstAdmin(
      db,
      auth,
      {
        name: values.name ?? "",
        email: values.email ?? "",
        locale: values.locale as "ro" | "ru" | "en",
      },
      { box, appUrl: env.APP_URL },
    );
    console.log(`Admin created. A set-password email to ${values.email} is queued for the worker.`);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  const code = (error as { code?: string }).code;
  console.error(
    code === "admin_exists"
      ? "An active admin already exists; add users in the app instead."
      : `admin:create failed: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`,
  );
  process.exit(1);
});
