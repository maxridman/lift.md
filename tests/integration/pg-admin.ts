import { randomUUID } from "node:crypto";

import { Client } from "pg";

/** Plain helpers with no vitest globals, so global-setup.ts can use them too. */
export const testDatabaseUrl = process.env.TEST_DATABASE_URL;

const IDENTIFIER = /^[a-z][a-z0-9_]{0,62}$/;

/** Names spliced into DDL must be plain identifiers (no quoting, no injection). */
export function assertIdentifier(name: string): string {
  if (!IDENTIFIER.test(name)) throw new Error(`not a plain identifier: ${name}`);
  return name;
}

export function withDatabase(url: string, database: string): string {
  assertIdentifier(database);
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

/** Lower-case letters, digits and underscores only: safe to splice into DDL. */
export function uniqueName(prefix: string): string {
  return assertIdentifier(`${prefix}_${randomUUID().replaceAll("-", "").slice(0, 16)}`);
}

export async function adminQuery(sql: string): Promise<void> {
  if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is not set");
  const admin = new Client({ connectionString: testDatabaseUrl });
  await admin.connect();
  try {
    await admin.query(sql);
  } finally {
    await admin.end();
  }
}
