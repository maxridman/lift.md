import { inject } from "vitest";

import {
  adminQuery,
  assertIdentifier,
  testDatabaseUrl,
  uniqueName,
  withDatabase,
} from "./pg-admin";

export { adminQuery, testDatabaseUrl, uniqueName, withDatabase };

/**
 * Integration tests need a real Postgres (17 in CI, docs/TESTING.md).
 * TEST_DATABASE_URL points at a server where the user may CREATE DATABASE
 * and CREATE ROLE; each test file gets its own throwaway database.
 *
 * `createMigratedDatabase` copies a template that global-setup.ts migrates
 * once per run, so a test file starts from the current schema without
 * replaying every migration.
 */
export const describeWithDb = testDatabaseUrl ? describe : describe.skip;

if (!testDatabaseUrl) {
  console.warn("TEST_DATABASE_URL is not set: integration tests are skipped.");
}

export interface TempDatabase {
  name: string;
  url: string;
  drop: () => Promise<void>;
}

async function create(template?: string): Promise<TempDatabase> {
  if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is not set");
  const name = uniqueName("lift_it");
  if (template) assertIdentifier(template);
  const sql = template ? `CREATE DATABASE ${name} TEMPLATE ${template}` : `CREATE DATABASE ${name}`;
  // Two files copying the template at the same instant can collide
  // ("source database is being accessed by other users"); retry briefly.
  for (let attempt = 0; ; attempt += 1) {
    try {
      await adminQuery(sql);
      break;
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code !== "55006" || attempt >= 20) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100 + attempt * 50));
    }
  }
  return {
    name,
    url: withDatabase(testDatabaseUrl, name),
    drop: () => adminQuery(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`),
  };
}

/** An empty database, for tests of the migrations themselves. */
export function createTempDatabase(): Promise<TempDatabase> {
  return create();
}

/** A database with every migration applied, copied from the run's template. */
export function createMigratedDatabase(): Promise<TempDatabase> {
  const template = inject("templateDatabase");
  if (!template) throw new Error("no template database: is global-setup.ts configured?");
  return create(template);
}
