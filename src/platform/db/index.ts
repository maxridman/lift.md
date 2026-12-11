import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type PoolConfig } from "pg";

import { serverEnv } from "@/platform/env";

let pool: Pool | undefined;
let db: NodePgDatabase | undefined;

/** Business time zone: `current_date` in SQL is the Moldovan date (docs/DATABASE.md section 1). */
export const DB_TIME_ZONE = "Europe/Chisinau";

/**
 * Connection settings for the app and worker. The time zone is set per
 * connection because role and database settings don't reach login users
 * that only inherit lift_app, nor databases copied from a template.
 */
export function poolConfig(connectionString: string): PoolConfig {
  return { connectionString, max: 10, options: `-c TimeZone=${DB_TIME_ZONE}` };
}

/** One pool per process. Server-only. */
export function getPool(): Pool {
  pool ??= new Pool(poolConfig(serverEnv().DATABASE_URL));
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
