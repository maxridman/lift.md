import { tmpdir } from "node:os";

import {
  type RegisterSource,
  type RunOutcome,
  runSyncJob,
  SYNC_REQUESTED,
} from "@/modules/companydir";
import type { ObjectStorage } from "@/modules/documents";
import { systemActor } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import type { Logger } from "@/platform/logger";

export const COMPANYDIR_SYNC = "companydir.sync";

/** Billing close (days 1 to 3) keeps the database quiet; a manual run still goes. */
export function isBillingClose(now: Date): boolean {
  return Number(todayInChisinau(now).slice(8, 10)) <= 3;
}

/**
 * `companydir.sync`: the daily check of the ASP page, or a run an admin
 * queued ("Run Import Now", "Upload Register File"), which arrives as the
 * outbox event `companydir.sync_requested.v1` carrying its `runId` and runs
 * on any day. Each run records its phase, progress and outcome in
 * `companydir.sync_run` (ADR-062) and logs one info line per phase.
 */
export function companydirSyncHandler(
  db: Db,
  deps: {
    source: RegisterSource;
    storage: ObjectStorage;
    log?: Pick<Logger, "info" | "warn" | "error">;
  },
  now: () => Date = () => new Date(),
) {
  return async (job: {
    data?: unknown;
  }): Promise<{ outcome: "skipped" } | { runs: RunOutcome[] }> => {
    const raw = (job.data ?? {}) as { type?: unknown; payload?: unknown };
    const data = (
      raw.type === SYNC_REQUESTED && typeof raw.payload === "object" ? (raw.payload ?? {}) : raw
    ) as { manual?: unknown; runId?: unknown };
    const manual = data.manual === true || typeof data.runId === "string";
    if (!manual && isBillingClose(now())) return { outcome: "skipped" };
    const worker = systemActor("worker:companydir", ["companydir.sync"], { requestId: newId() });
    const result = await runSyncJob(
      db,
      worker,
      { ...deps, tmpDir: tmpdir(), now },
      { runId: typeof data.runId === "string" ? data.runId : undefined, scheduled: !manual },
    );
    return Array.isArray(result) ? { runs: result } : result;
  };
}
