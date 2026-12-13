import type { Job } from "pg-boss";
import { z } from "zod";

import type { ObjectStorage, PdfRenderer } from "@/modules/documents";
import { actorOnBehalfOf } from "@/modules/identity";
import { createProjectFromOffer, recordContractRegistered } from "@/modules/projects";
import {
  getContractForProject,
  linkContractProject,
  markMilestonesDueFor,
  notifyOfferSubmitted,
  renderOfferPdf,
  type SupplierDetails,
  type VatPolicy,
} from "@/modules/sales";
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

const renderSchema = z.object({
  eventId: z.uuid(),
  payload: z.object({ offerId: z.uuid() }).loose(),
});

/**
 * `sales.offer.render-pdf`: the PDF of a submitted offer version. Reads sales
 * and the client (register) and stores a sales file; rendering or storage
 * failures throw, so pg-boss retries them.
 */
export function renderOfferPdfHandler(
  db: Db,
  deps: {
    storage: ObjectStorage;
    renderer: PdfRenderer;
    vat: VatPolicy;
    supplier: SupplierDetails;
  },
) {
  return async (job: JobLike) => {
    const parsed = renderSchema.safeParse(job.data);
    if (!parsed.success) return { outcome: "invalid_job" as const };
    const ctx = systemActor("worker:sales.offer.render-pdf", ["sales.read", "register.read"], {
      requestId: parsed.data.eventId,
    });
    return {
      outcome: await renderOfferPdf(db, ctx, deps, { offerId: parsed.data.payload.offerId }),
    };
  };
}

/**
 * `projects.from-offer`: an approved offer becomes a project and a task for
 * Legal. The event only names the contract; site, title and approver are
 * read from the sales records.
 */
export function projectFromOfferHandler(db: Db) {
  return async (job: JobLike) => {
    const { eventId, payload } = messageSchema.parse(job.data);
    const { contractId } = z.object({ contractId: z.uuid() }).loose().parse(payload);
    const worker = systemActor("worker:projects.from-offer", ["projects.read", "sales.read"], {
      requestId: eventId,
    });
    const contract = await getContractForProject(db, worker, { id: contractId });
    if (!contract) return "no_contract";
    const approver = await actorOnBehalfOf(db, {
      userId: contract.approvedBy,
      job: "projects.from-offer",
      requestId: eventId,
      now: new Date(),
    });
    return createProjectFromOffer(db, worker, approver, { eventId, contract });
  };
}

/** `sales.link-project`: the contract learns which project carries it out. */
export function linkProjectHandler(db: Db) {
  return async (job: JobLike) => {
    const { eventId, payload, occurredAt } = messageSchema.parse(job.data);
    const ctx = systemActor("worker:sales.link-project", ["sales.write"], { requestId: eventId });
    return linkContractProject(db, ctx, {
      eventId,
      payload,
      at: occurredAt ? new Date(occurredAt) : new Date(),
    });
  };
}

/** `projects.contract-registered`: the project's history and its Legal task learn of the registration. */
export function contractRegisteredHandler(db: Db) {
  return async (job: JobLike) => {
    const { eventId, payload, occurredAt } = messageSchema.parse(job.data);
    const ctx = systemActor("worker:projects.contract-registered", ["projects.read"], {
      requestId: eventId,
    });
    return recordContractRegistered(db, ctx, {
      eventId,
      payload,
      at: occurredAt ? new Date(occurredAt) : new Date(),
    });
  };
}

/** `sales.milestones-due`: registration and completed stages make milestones due. */
export function milestonesDueHandler(db: Db) {
  return async (job: JobLike) => {
    const { eventId, type, payload, occurredAt } = messageSchema.parse(job.data);
    const ctx = systemActor(
      "worker:sales.milestones-due",
      ["sales.contract.read", "billing.read"],
      { requestId: eventId },
    );
    return markMilestonesDueFor(db, ctx, {
      eventId,
      type: type ?? "",
      payload,
      at: occurredAt ? new Date(occurredAt) : new Date(),
    });
  };
}
