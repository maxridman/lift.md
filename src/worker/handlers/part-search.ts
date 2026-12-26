import type { Job } from "pg-boss";
import { z } from "zod";

import { type PartSearchModels, runPartSearch } from "@/modules/procurement";
import { type SystemActor, systemActor } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";

const messageSchema = z.object({ eventId: z.uuid(), payload: z.unknown() });

/** The worker's own rights: the queue, and the budget bell. */
export const partSearchWorker = (requestId: string): SystemActor =>
  systemActor("worker:procurement.part-search", ["procurement.sourcing.use", "assistant.manage"], {
    requestId,
  });

/** `procurement.part-search` (ADR-108): one part, a web search and a sorting call, the offers saved. */
export function partSearchHandler(db: Db, deps: { models?: PartSearchModels }) {
  return async (job: Pick<Job<unknown>, "data">) => {
    const { eventId, payload } = messageSchema.parse(job.data);
    return runPartSearch(db, partSearchWorker(eventId), { payload }, deps);
  };
}
