import type { Job } from "pg-boss";

import { purgeBin, sweepLinks } from "@/modules/files";
import { systemActor } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";

export const PURGE_BIN_QUEUE = "files.purge-bin";

/**
 * `files.purge-bin` (ADR-111), nightly: deletes what has been in the bin of Files for 30 days, or counts it; and
 * forgets password tries and the record of external links past their time.
 */
export function purgeBinHandler(db: Db, mode: "count" | "on") {
  return async (job: Pick<Job<unknown>, "id">) => {
    const ctx = systemActor("worker:files.bin", ["files.manage"], { requestId: job.id });
    const links = await sweepLinks(db, ctx);
    return { mode, ...(await purgeBin(db, ctx, { mode })), links };
  };
}
