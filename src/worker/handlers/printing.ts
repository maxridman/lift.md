import type { Job } from "pg-boss";
import { z } from "zod";

import { purgePrintPayloads } from "@/modules/printing";
import { markQrJobPrinted } from "@/modules/register";
import { systemActor } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";

/**
 * Printing jobs (ADR-072). `register.qr.mark-printed` consumes
 * `printing.job.done.v1` and marks the job's stickers printed, recorded
 * against the person who sent them. The purge clears old ZPL.
 */
const messageSchema = z.object({
  eventId: z.uuid(),
  payload: z.object({ requestedBy: z.uuid() }).loose(),
});
type JobLike = Pick<Job<unknown>, "data">;

export function markQrPrintedHandler(db: Db) {
  return async (job: JobLike) => {
    const { eventId, payload } = messageSchema.parse(job.data);
    const ctx = systemActor("worker:register.qr.mark-printed", ["register.qr.manage"], {
      requestId: eventId,
      onBehalfOf: payload.requestedBy,
    });
    return markQrJobPrinted(db, ctx, { eventId, payload });
  };
}

export function purgePrintPayloadsNow(db: Db): Promise<number> {
  return purgePrintPayloads(
    db,
    systemActor("worker:print-gateway", ["printing.printers.manage"], {
      requestId: crypto.randomUUID(),
    }),
  );
}
