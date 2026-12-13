import type { Job } from "pg-boss";
import { z } from "zod";

import { actorOnBehalfOf } from "@/modules/identity";
import {
  createRequestFromSparePart,
  getRequest,
  notifyRequestCreated,
  REQUEST_CANCELLED,
} from "@/modules/procurement";
import { recordProcurementHistory } from "@/modules/projects";
import { linkProcurementRequest, unlinkProcurementRequest } from "@/modules/servicing";
import { systemActor } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";

/**
 * Procurement jobs (M4 phases 5 and 6, docs/ARCHITECTURE.md section 3.5).
 * Each runs as the worker with only what it needs; a request from a spare
 * part is made on the sender's behalf with their permissions as they are now.
 */
const messageSchema = z.object({
  eventId: z.uuid(),
  type: z.string().optional(),
  payload: z.unknown(),
  occurredAt: z.iso.datetime().optional(),
});
type JobLike = Pick<Job<unknown>, "data">;

/** `procurement.notify-created`: a new request tells whoever orders. */
export function notifyRequestCreatedHandler(db: Db) {
  return async (job: JobLike) => {
    const { eventId, payload } = messageSchema.parse(job.data);
    const ctx = systemActor("worker:procurement.notify-created", ["procurement.manage"], {
      requestId: eventId,
    });
    return notifyRequestCreated(db, ctx, { eventId, payload });
  };
}

/** `procurement.from-spare-part`: "order through procurement" becomes a request. */
export function requestFromSparePartHandler(db: Db) {
  return async (job: JobLike) => {
    const { eventId, payload } = messageSchema.parse(job.data);
    const { requestedBy } = z.object({ requestedBy: z.uuid() }).loose().parse(payload);
    const worker = systemActor("worker:procurement.from-spare-part", ["procurement.read"], {
      requestId: eventId,
    });
    const sender = await actorOnBehalfOf(db, {
      userId: requestedBy,
      job: "procurement.from-spare-part",
      requestId: eventId,
      now: new Date(),
    });
    return createRequestFromSparePart(db, worker, sender, { eventId, payload });
  };
}

const createdSchema = z
  .object({
    requestId: z.uuid(),
    originType: z.string(),
    originId: z.uuid().nullish(),
  })
  .loose();

/**
 * `servicing.link-procurement`: the spare part learns which request buys it,
 * and forgets a cancelled one so it can be sent again.
 */
export function linkProcurementHandler(db: Db) {
  return async (job: JobLike) => {
    const { eventId, type, payload } = messageSchema.parse(job.data);
    const created = createdSchema.parse(payload);
    if (created.originType !== "spare_part" || !created.originId) return "not_a_part";
    const ctx = systemActor(
      "worker:servicing.link-procurement",
      ["servicing.parts.approve", "procurement.read"],
      { requestId: eventId },
    );
    const link = { sparePartId: created.originId, requestId: created.requestId };
    if (type === REQUEST_CANCELLED) return unlinkProcurementRequest(db, ctx, link);
    // Cancelled before this job ran: nothing to link.
    const { request } = await getRequest(db, ctx, { id: created.requestId });
    if (request.status === "cancelled") return "cancelled";
    return linkProcurementRequest(db, ctx, link);
  };
}

const actorSchema = z
  .object({ requestedBy: z.uuid().optional(), receivedBy: z.uuid().optional() })
  .loose();

/** `projects.procurement-history`: requests and arrivals show in the project's history. */
export function procurementHistoryHandler(db: Db) {
  return async (job: JobLike) => {
    const { eventId, type, payload, occurredAt } = messageSchema.parse(job.data);
    const who = actorSchema.parse(payload);
    const ctx = systemActor("worker:projects.procurement-history", ["projects.read"], {
      requestId: eventId,
      onBehalfOf: who.receivedBy ?? who.requestedBy,
    });
    return recordProcurementHistory(db, ctx, {
      eventId,
      eventType: type ?? "",
      payload,
      at: occurredAt ? new Date(occurredAt) : new Date(),
    });
  };
}
