import type { Job } from "pg-boss";
import { z } from "zod";

import { notifyRequestCreated } from "@/modules/procurement";
import { systemActor } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";

/**
 * Procurement jobs (M4 phase 5). A new purchase request tells whoever
 * orders; the worker does it because the requester may not list them.
 */
const messageSchema = z.object({ eventId: z.uuid(), payload: z.unknown() });

export function notifyRequestCreatedHandler(db: Db) {
  return async (job: Pick<Job<unknown>, "data">) => {
    const { eventId, payload } = messageSchema.parse(job.data);
    const ctx = systemActor("worker:procurement.notify-created", ["procurement.manage"], {
      requestId: eventId,
    });
    return notifyRequestCreated(db, ctx, { eventId, payload });
  };
}
