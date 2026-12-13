import { z } from "zod";

import { type ActorContext, authorize } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";

import { callRefreshAll, insertRefreshRun, selectLatestRuns } from "../db/runs";
import { REFRESH_TRIGGERS } from "../db/schema";

export type Deps = { now?: () => Date };
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

const refreshSchema = z.object({ trigger: z.enum(REFRESH_TRIGGERS) });

export type RefreshOutcome = { status: "ok" | "skipped"; durationMs: number };

/**
 * Refreshes the reporting views (worker job `reporting.refresh`, ADR-060) and
 * logs the run. A refresh already running makes this one `skipped` (not
 * logged). A failure is logged as `failed` with the database error code and
 * rethrown, so the job retries; the previous data stays readable.
 */
export async function refreshReports(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof refreshSchema>,
  deps: Deps = {},
): Promise<RefreshOutcome> {
  authorize(ctx, "reporting.refresh");
  const { trigger } = refreshSchema.parse(input);
  const startedAt = clock(deps);
  const id = newId(startedAt);
  try {
    const { skipped } = await callRefreshAll(db);
    if (skipped) return { status: "skipped", durationMs: 0 };
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    await insertRefreshRun(db, {
      id,
      trigger,
      status: "failed",
      startedAt,
      finishedAt: clock(deps),
      errorCode: typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) ? code : "refresh_failed",
    });
    throw error;
  }
  const finishedAt = clock(deps);
  await insertRefreshRun(db, { id, trigger, status: "ok", startedAt, finishedAt, errorCode: null });
  return { status: "ok", durationMs: finishedAt.getTime() - startedAt.getTime() };
}

export interface RefreshStatus {
  /** When the data shown was computed (the last successful refresh), if ever. */
  asOf: Date | null;
  lastFailedAt: Date | null;
}

/** For the overview's "as of" line and stale warning. */
export async function getRefreshStatus(db: Db, ctx: ActorContext): Promise<RefreshStatus> {
  authorize(ctx, "reporting.overview.read");
  const { last, lastOk } = await selectLatestRuns(db);
  return {
    asOf: lastOk?.startedAt ?? null,
    lastFailedAt: last && last.status === "failed" ? last.startedAt : null,
  };
}
