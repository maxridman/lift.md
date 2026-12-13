import { desc, eq, sql } from "drizzle-orm";

import type { Db, DbExecutor } from "@/platform/db/transaction";

import { type RefreshTrigger, refreshRun } from "./schema";

export type RefreshRunRow = typeof refreshRun.$inferSelect;

/** A refresh that runs longer is cancelled (SQLSTATE 57014) and retried. */
export const REFRESH_TIMEOUT = "120s";

/**
 * Refreshes every reporting view through the SECURITY DEFINER function
 * (migration 0046), in its own transaction with a statement timeout (set
 * here: one set inside the function would not apply). `skipped` when another
 * refresh holds the lock.
 */
export async function callRefreshAll(db: Db): Promise<{ skipped: boolean }> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('statement_timeout', ${REFRESH_TIMEOUT}, true)`);
    const res = await tx.execute<{ r: { skipped: boolean } }>(
      sql`SELECT reporting.refresh_all() AS r`,
    );
    return { skipped: res.rows[0]!.r.skipped };
  });
}

export async function insertRefreshRun(
  db: DbExecutor,
  row: {
    id: string;
    trigger: RefreshTrigger;
    status: "ok" | "failed";
    startedAt: Date;
    finishedAt: Date;
    errorCode: string | null;
  },
): Promise<void> {
  await db.insert(refreshRun).values({
    ...row,
    durationMs: Math.max(0, row.finishedAt.getTime() - row.startedAt.getTime()),
  });
}

/** The latest run, and the latest one that succeeded (the data's "as of"). */
export async function selectLatestRuns(
  db: DbExecutor,
): Promise<{ last: RefreshRunRow | null; lastOk: RefreshRunRow | null }> {
  const [last] = await db.select().from(refreshRun).orderBy(desc(refreshRun.startedAt)).limit(1);
  const [lastOk] = await db
    .select()
    .from(refreshRun)
    .where(eq(refreshRun.status, "ok"))
    .orderBy(desc(refreshRun.startedAt))
    .limit(1);
  return { last: last ?? null, lastOk: lastOk ?? null };
}
