import type { Job } from "pg-boss";
import { z } from "zod";

import {
  type AffectedKey,
  billingMonthSchema,
  generatePeriod,
  refreshAfterChange,
  renderStatementPdf,
} from "@/modules/billing";
import type { ObjectStorage, PdfRenderer } from "@/modules/documents";
import { actorOnBehalfOf } from "@/modules/identity";
import { systemActor } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { DomainError } from "@/platform/problem";

type JobLike = Pick<Job<unknown>, "data">;

const generateSchema = z.object({
  eventId: z.uuid(),
  payload: z.object({ month: billingMonthSchema, userId: z.uuid() }),
});

/**
 * `billing.period.generate`: a month generation requested from the billing
 * screen, run on the user's behalf with their permissions as they are now.
 * A refusal (permission, closed month) won't change on retry.
 */
export function generatePeriodHandler(db: Db) {
  return async (job: JobLike) => {
    const parsed = generateSchema.safeParse(job.data);
    // A malformed job never becomes valid: drop it instead of retrying.
    if (!parsed.success) return { outcome: "invalid_job" as const };
    const { eventId, payload } = parsed.data;
    const ctx = await actorOnBehalfOf(db, {
      userId: payload.userId,
      job: "billing.generate",
      requestId: eventId,
      now: new Date(),
    });
    if (!ctx) return { outcome: "user_inactive" as const };
    try {
      const result = await generatePeriod(db, ctx, { month: payload.month });
      return { outcome: "generated" as const, ...result, failed: result.failed.length };
    } catch (error) {
      if (error instanceof DomainError) return { outcome: error.code };
      throw error;
    }
  };
}

const day = z.iso.date();
const eventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.enum(["servicing.idle_period.confirmed.v1", "servicing.idle_period.changed.v1"]),
    payload: z.object({ elevatorId: z.uuid(), from: day }),
  }),
  z.object({
    type: z.literal("servicing.spare_part.approved.v1"),
    payload: z.object({ elevatorId: z.uuid(), month: day }),
  }),
  z.object({
    type: z.literal("register.fee.changed.v1"),
    payload: z.object({ contractId: z.uuid(), fromMonth: billingMonthSchema }),
  }),
  z.object({
    type: z.literal("register.contract.terminated.v1"),
    payload: z.object({ contractId: z.uuid(), lastDay: day }),
  }),
  z.object({
    type: z.literal("register.building.type_changed.v1"),
    payload: z.object({ buildingId: z.uuid() }),
  }),
]);

/** The billing events that can change a statement's inputs. */
export const REFRESH_EVENTS = eventSchema.options.flatMap((o) =>
  "options" in o.shape.type ? [...o.shape.type.options] : [o.shape.type.value],
);

/** Which statements an input change can affect (pure; unit tested). */
export function affectedKey(event: z.infer<typeof eventSchema>): AffectedKey {
  switch (event.type) {
    case "servicing.idle_period.confirmed.v1":
    case "servicing.idle_period.changed.v1":
      return { elevatorId: event.payload.elevatorId, fromMonth: event.payload.from };
    case "servicing.spare_part.approved.v1":
      return { elevatorId: event.payload.elevatorId, fromMonth: event.payload.month };
    case "register.fee.changed.v1":
      return { contractId: event.payload.contractId, fromMonth: `${event.payload.fromMonth}-01` };
    case "register.contract.terminated.v1":
      return { contractId: event.payload.contractId, fromMonth: event.payload.lastDay };
    case "register.building.type_changed.v1":
      // A type change runs forward from now, but any open month may hold it.
      return { buildingId: event.payload.buildingId, fromMonth: "2000-01-01" };
  }
}

/**
 * `billing.inputs.refresh`: flags drafts and approved statements whose
 * inputs a servicing or register change touched (writes only flags).
 */
export function refreshInputsHandler(db: Db) {
  return async (job: JobLike) => {
    const message = z.object({ eventId: z.uuid() }).loose().safeParse(job.data);
    const event = eventSchema.safeParse(job.data);
    if (!message.success || !event.success) return { outcome: "invalid_job" as const };
    const ctx = systemActor("worker:billing.refresh", ["billing.statement.generate"], {
      requestId: message.data.eventId,
    });
    return refreshAfterChange(db, ctx, affectedKey(event.data));
  };
}

const renderSchema = z.object({
  eventId: z.uuid(),
  payload: z.object({ versionId: z.uuid() }),
});

/**
 * `billing.statement.render-pdf`: the Forma 2 PDF of an approved version.
 * A system actor that may only read billing (and so store billing files).
 * Rendering or storage failures throw, so pg-boss retries them.
 */
export function renderPdfHandler(db: Db, deps: { storage: ObjectStorage; renderer: PdfRenderer }) {
  const actor = (requestId: string) =>
    systemActor("worker:billing.render-pdf", ["billing.read"], { requestId });
  return async (job: JobLike) => {
    const parsed = renderSchema.safeParse(job.data);
    if (!parsed.success) return { outcome: "invalid_job" as const };
    const outcome = await renderStatementPdf(db, actor(parsed.data.eventId), deps, {
      versionId: parsed.data.payload.versionId,
    });
    return { outcome };
  };
}
