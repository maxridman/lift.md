import { tmpdir } from "node:os";

import { type RegisterSource, type SyncReport, syncFromSource } from "@/modules/companydir";
import { systemActor } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";

export const COMPANYDIR_SYNC = "companydir.sync";

/** Billing close (days 1 to 3) keeps the database quiet; a manual run still goes. */
export function isBillingClose(now: Date): boolean {
  return Number(todayInChisinau(now).slice(8, 10)) <= 3;
}

/**
 * `companydir.sync`: the daily check of the ASP page. A job with
 * `{ manual: true, requestedBy }` comes from an admin and runs on any day.
 */
export function companydirSyncHandler(
  db: Db,
  source: RegisterSource,
  now: () => Date = () => new Date(),
) {
  return async (job: { data?: unknown }): Promise<SyncReport | { outcome: "skipped" }> => {
    const data = (job.data ?? {}) as { manual?: unknown; requestedBy?: unknown };
    const manual = data.manual === true;
    if (!manual && isBillingClose(now())) return { outcome: "skipped" };
    const onBehalfOf = typeof data.requestedBy === "string" ? data.requestedBy : undefined;
    const actor = systemActor("worker:companydir", ["companydir.sync"], {
      requestId: newId(),
      onBehalfOf,
    });
    return syncFromSource(db, actor, source, { tmpDir: tmpdir() });
  };
}
