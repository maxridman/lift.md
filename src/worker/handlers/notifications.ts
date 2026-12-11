import type { Job } from "pg-boss";
import { z } from "zod";

import { deliver, type Mailer } from "@/modules/notifications";
import type { SecretBox } from "@/platform/crypto";
import type { Db } from "@/platform/db/transaction";

const messageSchema = z.object({
  eventId: z.uuid(),
  payload: z.object({ deliveryId: z.uuid() }),
});

/** `notifications.deliver`: validates the relayed event, then sends the delivery. */
export function deliverHandler(
  db: Db,
  deps: { mailer: Mailer; box: SecretBox },
  retryLimit: number,
) {
  return async (job: Pick<Job<unknown>, "data" | "retryCount">) => {
    const message = messageSchema.parse(job.data);
    return deliver(db, deps, {
      eventId: message.eventId,
      deliveryId: message.payload.deliveryId,
      retryCount: job.retryCount,
      retryLimit,
    });
  };
}
