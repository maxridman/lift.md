import { randomUUID } from "node:crypto";

import { Client } from "pg";

/**
 * Integration tests need a real Postgres (17 in CI, docs/TESTING.md).
 * TEST_DATABASE_URL points at a server where the user may CREATE DATABASE;
 * each test file gets its own throwaway database.
 */
export const testDatabaseUrl = process.env.TEST_DATABASE_URL;

export const describeWithDb = testDatabaseUrl ? describe : describe.skip;

if (!testDatabaseUrl) {
  console.warn("TEST_DATABASE_URL is not set: integration tests are skipped.");
}

function withDatabase(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

export async function createTempDatabase(): Promise<{ url: string; drop: () => Promise<void> }> {
  if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is not set");
  const name = `lift_it_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const admin = new Client({ connectionString: testDatabaseUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  return {
    url: withDatabase(testDatabaseUrl, name),
    drop: async () => {
      const cleanup = new Client({ connectionString: testDatabaseUrl });
      await cleanup.connect();
      await cleanup.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await cleanup.end();
    },
  };
}
