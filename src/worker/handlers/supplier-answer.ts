import type { Job } from "pg-boss";
import { z } from "zod";

import { type PartSorter, runSupplierAnswer } from "@/modules/procurement";
import type { Db } from "@/platform/db/transaction";

import { partSearchWorker } from "./part-search";

const messageSchema = z.object({ eventId: z.uuid(), payload: z.unknown() });

/** `procurement.read-answer` (ADR-109): one pasted answer, one model call, a draft saved. */
export function supplierAnswerHandler(db: Db, deps: { reader?: PartSorter }) {
  return async (job: Pick<Job<unknown>, "data">) => {
    const { eventId, payload } = messageSchema.parse(job.data);
    return runSupplierAnswer(db, partSearchWorker(eventId), { payload }, deps);
  };
}
