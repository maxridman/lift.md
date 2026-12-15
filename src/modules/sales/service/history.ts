import type { ActorContext } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";
import type { JsonObject } from "@/platform/json";

import { insertOpportunityEvent } from "../db/opportunities";

/**
 * Writes one row of opportunity history (ADR-059, as ADR-058) in the
 * caller's transaction, next to its audit row. `data` holds ids and short
 * display values only.
 */
export async function recordOpportunityEvent(
  tx: DbExecutor,
  ctx: ActorContext,
  event: { opportunityId: string | null; type: string; data?: JsonObject; at: Date },
): Promise<void> {
  // A sales contract made by hand without a lead has no opportunity history (ADR-082).
  if (event.opportunityId === null) return;
  const actorId = ctx.kind === "user" ? ctx.userId : (ctx.onBehalfOf ?? null);
  await insertOpportunityEvent(tx, {
    opportunityId: event.opportunityId,
    type: event.type,
    data: event.data ?? {},
    actorId,
    actorLabel: ctx.kind === "user" ? `user:${ctx.userId}` : ctx.name,
    at: event.at,
  });
}
