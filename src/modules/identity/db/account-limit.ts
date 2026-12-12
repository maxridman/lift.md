import { createHash } from "node:crypto";

import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { newId } from "@/platform/ids";

/**
 * Sign-in attempts per account, in Better Auth's own `identity.rate_limit`
 * table under keys of our own (`acct:` + sha256 of the identifier, so no
 * address or phone number is stored). A fixed window that starts at the first
 * attempt; one atomic upsert, so concurrent attempts are all counted. The
 * IP limit alone is not enough: X-Forwarded-For is only as honest as the edge.
 */
export function accountLimitKey(identifier: string): string {
  const normalized = identifier.trim().toLowerCase();
  return `acct:${createHash("sha256").update(normalized).digest("hex")}`;
}

export async function countAccountAttempt(
  db: NodePgDatabase,
  key: string,
  windowMs: number,
  nowMs: number,
): Promise<number> {
  const result = await db.execute<{ count: number }>(sql`
    INSERT INTO identity.rate_limit (id, key, count, last_request)
    VALUES (${newId()}, ${key}, 1, ${nowMs})
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN identity.rate_limit.last_request <= ${nowMs - windowMs}
                   THEN 1 ELSE identity.rate_limit.count + 1 END,
      last_request = CASE WHEN identity.rate_limit.last_request <= ${nowMs - windowMs}
                   THEN ${nowMs} ELSE identity.rate_limit.last_request END
    RETURNING count`);
  return Number(result.rows[0]?.count ?? 0);
}
