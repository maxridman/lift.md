import { and, asc, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { ACTIVE_SYNC_PHASES, snapshot, syncRun } from "./schema";

/**
 * Import runs (companydir module only, ADR-062): the request, the worker's
 * phase and counters, and the outcome. Progress writes are single short
 * UPDATEs by id on the pool, never inside the import's transaction.
 */
export type RunRow = typeof syncRun.$inferSelect;
export type RunInsert = typeof syncRun.$inferInsert;
export type RunPatch = Partial<Omit<RunInsert, "id" | "trigger" | "requestedBy" | "requestedAt">>;

const UNIQUE_VIOLATION = "23505";

function isUniqueViolation(error: unknown): boolean {
  for (let e: unknown = error; e; e = (e as { cause?: unknown }).cause) {
    if ((e as { code?: unknown }).code === UNIQUE_VIOLATION) return true;
  }
  return false;
}

/** Inserts a run; false when another run is already queued or working (one-active index). */
export async function insertRun(db: DbExecutor, row: RunInsert): Promise<boolean> {
  try {
    await db.insert(syncRun).values(row);
    return true;
  } catch (error) {
    if (isUniqueViolation(error)) return false;
    throw error;
  }
}

/**
 * A progress write: only while the run is still active. A run already marked
 * stale (or finished) stays as it is; false then, so the caller can stop.
 */
export async function updateRun(db: DbExecutor, id: string, patch: RunPatch): Promise<boolean> {
  const rows = await db
    .update(syncRun)
    .set(patch)
    .where(and(eq(syncRun.id, id), isNull(syncRun.finishedAt)))
    .returning({ id: syncRun.id });
  return rows.length > 0;
}

/**
 * The worker's final write (a terminal phase with its finish time): on an
 * active run, or on one marked stale meanwhile, so a slow import that did
 * finish records its true outcome. Never revives a run.
 */
export async function finishRun(db: DbExecutor, id: string, patch: RunPatch): Promise<boolean> {
  const rows = await db
    .update(syncRun)
    .set(patch)
    .where(and(eq(syncRun.id, id), or(isNull(syncRun.finishedAt), eq(syncRun.error, "stale"))))
    .returning({ id: syncRun.id });
  return rows.length > 0;
}

/** Takes this queued run over for the worker; null when it is no longer queued. */
export async function claimRun(
  db: DbExecutor,
  id: string,
  patch: RunPatch,
): Promise<RunRow | null> {
  const [row] = await db
    .update(syncRun)
    .set(patch)
    .where(and(eq(syncRun.id, id), eq(syncRun.phase, "queued")))
    .returning();
  return row ?? null;
}

/** Takes the oldest queued run over (a request whose job the queue dropped). */
export async function claimNextQueued(db: DbExecutor, patch: RunPatch): Promise<RunRow | null> {
  const [next] = await db
    .select({ id: syncRun.id })
    .from(syncRun)
    .where(eq(syncRun.phase, "queued"))
    .orderBy(asc(syncRun.requestedAt))
    .limit(1);
  return next ? claimRun(db, next.id, patch) : null;
}

/**
 * Marks runs failed whose worker went quiet: working with no update since
 * `activeBefore`, or still queued since `queuedBefore`. Returns how many.
 */
export async function failStaleRuns(
  db: DbExecutor,
  input: { activeBefore: Date; queuedBefore: Date; now: Date },
): Promise<number> {
  const working = ACTIVE_SYNC_PHASES.filter((p) => p !== "queued");
  const rows = await db
    .update(syncRun)
    .set({ phase: "failed", error: "stale", finishedAt: input.now, updatedAt: input.now })
    .where(
      or(
        and(inArray(syncRun.phase, [...working]), lt(syncRun.updatedAt, input.activeBefore)),
        and(eq(syncRun.phase, "queued"), lt(syncRun.requestedAt, input.queuedBefore)),
      ),
    )
    .returning({ id: syncRun.id });
  return rows.length;
}

export interface RunWithSnapshot extends RunRow {
  snapshotDate: string | null;
  rowsTotal: number | null;
  rowsNew: number | null;
  rowsChanged: number | null;
  rowsRemoved: number | null;
  warnings: unknown;
}

/** The newest runs, newest first, with their snapshot's date, counts and warnings. */
export async function selectRuns(db: DbExecutor, limit: number): Promise<RunWithSnapshot[]> {
  const rows = await db
    .select({
      run: syncRun,
      snapshotDate: snapshot.snapshotDate,
      rowsTotal: snapshot.rowsTotal,
      rowsNew: snapshot.rowsNew,
      rowsChanged: snapshot.rowsChanged,
      rowsRemoved: snapshot.rowsRemoved,
      warnings: snapshot.warnings,
    })
    .from(syncRun)
    .leftJoin(snapshot, eq(snapshot.id, syncRun.snapshotId))
    .orderBy(desc(syncRun.requestedAt), desc(syncRun.id))
    .limit(limit);
  return rows.map(({ run, ...s }) => ({ ...run, ...s }));
}

export async function selectRun(db: DbExecutor, id: string): Promise<RunRow | null> {
  const [row] = await db.select().from(syncRun).where(eq(syncRun.id, id)).limit(1);
  return row ?? null;
}

/** The run queued or working now, if any (stale ones included: the caller decides). */
export async function selectActiveRun(db: DbExecutor): Promise<RunRow | null> {
  const [row] = await db
    .select()
    .from(syncRun)
    .where(inArray(syncRun.phase, [...ACTIVE_SYNC_PHASES]))
    .limit(1);
  return row ?? null;
}

/** SQL: this snapshot row has a run that wrote since `since` and has not finished. */
export function snapshotHasLiveRun(since: Date) {
  return sql`EXISTS (SELECT 1 FROM companydir.sync_run r
                      WHERE r.snapshot_id = companydir.snapshot.id
                        AND r.finished_at IS NULL
                        AND r.updated_at >= ${since})`;
}
