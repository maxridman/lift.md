import type { Job } from "pg-boss";
import { z } from "zod";

import type { ObjectStorage } from "@/modules/documents";
import {
  deliver,
  type Mailer,
  notifyPermissionHolders,
  type PushGateway,
  requestPush,
  sendPush,
  type SmsGatewayFactory,
} from "@/modules/notifications";
import { systemActor } from "@/platform/actor";
import type { SecretBox } from "@/platform/crypto";
import type { Db, DbExecutor } from "@/platform/db/transaction";

const messageSchema = z.object({
  eventId: z.uuid(),
  payload: z.object({ deliveryId: z.uuid() }),
});

/** `notifications.deliver`: validates the relayed event, then sends the delivery. */
export function deliverHandler(
  db: Db,
  deps: { mailer: Mailer; box: SecretBox; storage: ObjectStorage; sms?: SmsGatewayFactory },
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

/** `notifications.push` (ADR-119): one bell notice, decided once for the person's devices. */
export function pushHandler(db: Db) {
  return async (job: Pick<Job<unknown>, "data">) => requestPush(db, {}, job.data);
}

/** `notifications.push-send` (ADR-119): one push to one device. */
export function pushSendHandler(db: Db, deps: { gateway: PushGateway; appUrl: string }) {
  return async (job: Pick<Job<unknown>, "data">) => sendPush(db, deps, job.data);
}

/**
 * Relay hook: an outbox event that gave up (its jobs were never queued)
 * notifies everyone who watches jobs (`admin.jobs.read`), M2 phase 9.
 */
export async function alertAdmins(
  tx: DbExecutor,
  event: { eventId: string; eventType: string },
): Promise<void> {
  const ctx = systemActor("worker:outbox.relay", ["admin.jobs.read"], {
    requestId: event.eventId,
  });
  await notifyPermissionHolders(tx, ctx, {
    template: "platform.outbox.gave_up",
    data: { eventType: event.eventType.slice(0, 200) },
  });
}
