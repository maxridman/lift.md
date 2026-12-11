import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { serverEnv } from "@/platform/env";

let pool: Pool | undefined;
let db: NodePgDatabase | undefined;

/** One pool per process. Server-only. */
export function getPool(): Pool {
  pool ??= new Pool({ connectionString: serverEnv().DATABASE_URL, max: 10 });
  return pool;
}

export function getDb(): NodePgDatabase {
  db ??= drizzle(getPool());
  return db;
}

/** Cheap liveness probe used by the health check. */
export async function pingDatabase(timeoutMs = 2_000): Promise<boolean> {
  const client = await Promise.race([
    getPool().connect(),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("db connect timeout")), timeoutMs),
    ),
  ]).catch(() => undefined);
  if (!client) return false;
  try {
    await client.query("SELECT 1");
    return true;
  } catch {
    return false;
  } finally {
    client.release();
  }
}
