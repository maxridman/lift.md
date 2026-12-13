import type { Job } from "pg-boss";
import { z } from "zod";

import { notifyOfferSubmitted } from "@/modules/sales";
import { systemActor } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";

/** Sales jobs (M6, docs/ARCHITECTURE.md section 3.5): each runs as the worker with only what it needs. */
const messageSchema = z.object({
  eventId: z.uuid(),
  type: z.string().optional(),
  payload: z.unknown(),
  occurredAt: z.iso.datetime().optional(),
});
type JobLike = Pick<Job<unknown>, "data">;

/** `sales.notify-offer-submitted`: a submitted offer tells whoever approves offers. */
export function notifyOfferSubmittedHandler(db: Db) {
  return async (job: JobLike) => {
    const { eventId, payload } = messageSchema.parse(job.data);
    const ctx = systemActor("worker:sales.notify-offer-submitted", ["sales.offer.approve"], {
      requestId: eventId,
    });
    return notifyOfferSubmitted(db, ctx, { eventId, payload });
  };
}
