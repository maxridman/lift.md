import type { Job } from "pg-boss";
import { z } from "zod";

import { notifyNewsPublishers } from "@/modules/news";
import { systemActor } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";

const messageSchema = z.object({
  eventId: z.uuid(),
  type: z.string().optional(),
  payload: z.unknown(),
  occurredAt: z.iso.datetime().optional(),
});
type JobLike = Pick<Job<unknown>, "data">;

/**
 * `news.notify-publishers` (ADR-100 part B): a proposed news item tells
 * the publishers. Runs as the worker because its author may not list who
 * publishes.
 */
export function notifyNewsPublishersHandler(db: Db) {
  return async (job: JobLike) => {
    const { eventId, payload } = messageSchema.parse(job.data);
    const ctx = systemActor("worker:news.notify-publishers", ["news.publish"], {
      requestId: eventId,
    });
    return notifyNewsPublishers(db, ctx, { eventId, payload });
  };
}
