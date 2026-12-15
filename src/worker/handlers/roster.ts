import type { Job } from "pg-boss";
import { z } from "zod";

import { actorOnBehalfOf } from "@/modules/identity";
import { recordVisit, type VisitOutcome, visitRecordedSchema } from "@/modules/roster";
import { can } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";

/** Roster jobs (CRM revision 2 PR C, ADR-081). */
const messageSchema = z.object({
  eventId: z.uuid(),
  payload: visitRecordedSchema,
});
type JobLike = Pick<Job<unknown>, "data">;

/**
 * `roster.visit-recorded` (on servicing.visit.recorded.v1): acting for the
 * visit's author, marks their day for that lift Visited. An author outside
 * the maintenance team, or no longer active, is skipped. Running the same
 * event twice changes nothing.
 */
export function visitRecordedHandler(db: Db, deps: { now?: () => Date } = {}) {
  return async (job: JobLike): Promise<VisitOutcome | "invalid_job" | "author_inactive"> => {
    const parsed = messageSchema.safeParse(job.data);
    if (!parsed.success) return "invalid_job";
    const { eventId, payload } = parsed.data;
    const now = (deps.now ?? (() => new Date()))();
    const actor = await actorOnBehalfOf(db, {
      userId: payload.authorId,
      job: "roster.visit-recorded",
      requestId: eventId,
      now,
    });
    if (!actor) return "author_inactive";
    if (!can(actor, "roster.maintenance.member")) return "not_member";
    return recordVisit(db, actor, payload, deps);
  };
}
