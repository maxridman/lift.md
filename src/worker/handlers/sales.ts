import type { Job } from "pg-boss";
import { z } from "zod";

import type { ObjectStorage, PdfRenderer } from "@/modules/documents";
import {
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
