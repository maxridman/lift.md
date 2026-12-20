import type { Job } from "pg-boss";
import { z } from "zod";

import { notifySuggestionManagers } from "@/modules/suggestions";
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
 * `suggestions.notify-managers` (ADR-100 part C): a new improvement request,
 * or its author's reply, tells the Global Admins. Runs as the worker because
 * the author may not list who manages requests.
 */
export function notifySuggestionManagersHandler(db: Db) {
  return async (job: JobLike) => {
    const { eventId, payload } = messageSchema.parse(job.data);
    const ctx = systemActor("worker:suggestions.notify-managers", ["suggestions.manage"], {
      requestId: eventId,
    });
    return notifySuggestionManagers(db, ctx, { eventId, payload });
  };
}
