import { z } from "zod";

import { type ActorContext, authorize } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import type { JsonObject } from "@/platform/json";
import { markProcessed } from "@/platform/outbox";

import { insertProjectEvent, selectProject } from "../db/projects";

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

export const PROCUREMENT_HISTORY_SUBSCRIBER = "projects.procurement-history";

const procurementPayload = z.object({
  requestId: z.uuid(),
  number: z.string().regex(/^CA-[0-9]{4,}$/),
  projectId: z.uuid().nullish(),
  complete: z.boolean().optional(),
});

/**
 * Worker side (`projects.procurement-history`, M4 phase 6): a purchase
 * request for a project, or goods arriving for it, appear in the project's
 * history once per event. `ctx` acts on behalf of whoever did it.
 */
export async function recordProcurementHistory(
  db: Db,
  ctx: ActorContext,
  job: { eventId: string; eventType: string; payload: unknown; at: Date },
): Promise<"recorded" | "duplicate" | "no_project"> {
  authorize(ctx, "projects.read");
  const data = procurementPayload.parse(job.payload);
  if (!data.projectId) return "no_project";
  const projectId = data.projectId;
  return db.transaction(async (tx) => {
    if (!(await markProcessed(tx, PROCUREMENT_HISTORY_SUBSCRIBER, job.eventId))) return "duplicate";
    if (!(await selectProject(tx, projectId))) return "no_project";
    const received = job.eventType === "procurement.goods.received.v1";
    await recordProjectEvent(tx, ctx, {
      projectId,
      type: received ? "procurement.received" : "procurement.requested",
      data: received
        ? { requestId: data.requestId, number: data.number, complete: data.complete ?? false }
        : { requestId: data.requestId, number: data.number },
      at: job.at,
    });
    return "recorded";
  });
}
