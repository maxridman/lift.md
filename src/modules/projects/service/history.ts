import type { ActorContext } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";
import type { JsonObject } from "@/platform/json";

import { insertProjectEvent } from "../db/projects";

/**
 * Writes one row of project history (ADR-058) in the caller's transaction,
 * next to its audit row. `data` holds ids and short display values only.
 */
export async function recordProjectEvent(
  tx: DbExecutor,
  ctx: ActorContext,
  event: { projectId: string; taskId?: string | null; type: string; data?: JsonObject; at: Date },
): Promise<void> {
  const actorId = ctx.kind === "user" ? ctx.userId : (ctx.onBehalfOf ?? null);
  await insertProjectEvent(tx, {
    projectId: event.projectId,
    taskId: event.taskId ?? null,
    type: event.type,
    data: event.data ?? {},
    actorId,
    actorLabel: ctx.kind === "user" ? `user:${ctx.userId}` : ctx.name,
    at: event.at,
  });
}
