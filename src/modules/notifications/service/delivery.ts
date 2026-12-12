import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, systemActor } from "@/platform/actor";
import type { SecretBox } from "@/platform/crypto";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit, markProcessed } from "@/platform/outbox";

import {
  type DeliveryRow,
  expireQueued,
  insertDelivery,
  lockDelivery,
  markAttemptFailed,
  markSent,
} from "../db/delivery";
import type { Mailer } from "../ports";
import { AUTH_TEMPLATES, type AuthTemplate, renderAuthEmail } from "./render";

/**
 * Auth emails (docs/ARCHITECTURE.md section 3.5, `notifications.deliver`).
 * The request only stores the delivery, with its link sealed, and emits an
 * event; the worker sends it. No email leaves inside a user request.
 */
export const DELIVERY_REQUESTED = "notifications.delivery.requested.v1";
export const DELIVER_SUBSCRIBER = "notifications.deliver";

const requestSchema = z.object({
  template: z.enum(Object.keys(AUTH_TEMPLATES) as [AuthTemplate, ...AuthTemplate[]]),
  recipient: z.email().max(320),
  locale: z.enum(["ro", "ru", "en"]),
  link: z.url({ protocol: /^https?$/ }).max(2000),
  hours: z
    .number()
    .int()
    .min(1)
    .max(24 * 30),
});
export type AuthEmailRequest = z.input<typeof requestSchema>;

/**
 * Queues an auth email in the caller's transaction. Like recordAudit it does
 * not authorize: identity calls it after its own check (inviting a user needs
 * identity.user.manage; a reset request is anonymous and rate limited). The
 * caller's audit row records the business action. Returns the delivery id.
 */
export async function requestAuthEmail(
  tx: DbExecutor,
  ctx: ActorContext | null,
  input: AuthEmailRequest,
  box: SecretBox,
): Promise<string> {
  const request = requestSchema.parse(input);
  const id = newId();
  const sealed = box.seal(
    JSON.stringify({ link: request.link, hours: request.hours }),
    `delivery:${id}`,
  );
  await insertDelivery(tx, {
    id,
    template: request.template,
    channel: "email",
    recipient: request.recipient,
    locale: request.locale,
    secretCiphertext: sealed.ciphertext,
    secretNonce: sealed.nonce,
    secretKeyVersion: sealed.keyVersion,
  });
  await emit(tx, ctx, {
    type: DELIVERY_REQUESTED,
    aggregateType: "delivery",
    aggregateId: id,
    payload: { deliveryId: id },
  });
  return id;
}

export interface DeliverJob {
  eventId: string;
  deliveryId: string;
  /** pg-boss retry count of this attempt; at `retryLimit` the delivery fails for good. */
  retryCount: number;
  retryLimit: number;
}

export type DeliverOutcome = "sent" | "duplicate" | "skipped";

const secretSchema = requestSchema.pick({ link: true, hours: true });

/** Opens and checks the sealed link; any failure has one fixed message, so no fragment leaks into last_error. */
function openSecret(box: SecretBox, row: DeliveryRow): z.infer<typeof secretSchema> {
  try {
    return secretSchema.parse(
      JSON.parse(
        box.open(
          {
            ciphertext: row.secretCiphertext!,
            nonce: row.secretNonce!,
            keyVersion: row.secretKeyVersion!,
          },
          `delivery:${row.id}`,
        ),
      ),
    );
  } catch {
    throw new Error("delivery secret unreadable");
  }
}

/**
 * Sends one delivery. Runs in one transaction that locks the row and records
 * the event as processed, so a duplicate job or a second worker sends
 * nothing. A failed send is recorded and rethrown for pg-boss to retry; the
 * last attempt marks the delivery failed and wipes its secret. If the commit
 * fails after the SMTP server accepted the mail, the retry sends it again:
 * email is at least once.
 */
export async function deliver(
  db: Db,
  deps: { mailer: Mailer; box: SecretBox },
  job: DeliverJob,
): Promise<DeliverOutcome> {
  const actor = systemActor("worker:notifications.deliver", [], { requestId: job.eventId });
  try {
    return await db.transaction(async (tx) => {
      if (!(await markProcessed(tx, DELIVER_SUBSCRIBER, job.eventId))) return "duplicate";
      const row = await lockDelivery(tx, job.deliveryId);
      if (!row || row.status !== "queued" || !row.secretCiphertext) return "skipped";
      const secret = openSecret(deps.box, row);
      const mail = renderAuthEmail(
        row.template as AuthTemplate,
        row.locale as "ro" | "ru" | "en",
        secret,
      );
      await deps.mailer.send({ to: row.recipient, ...mail });
      await markSent(tx, row.id);
      await recordAudit(tx, actor, {
        action: "notifications.delivery.sent",
        entityType: "delivery",
        entityId: row.id,
        after: { template: row.template, channel: row.channel },
      });
      return "sent";
    });
  } catch (error) {
    const final = job.retryCount >= job.retryLimit;
    await db.transaction(async (tx) => {
      const attempts = await markAttemptFailed(tx, job.deliveryId, describe(error), final);
      if (final && attempts !== undefined) {
        await recordAudit(tx, actor, {
          action: "notifications.delivery.failed",
          entityType: "delivery",
          entityId: job.deliveryId,
          after: { attempts },
        });
      }
    });
    throw error;
  }
}

/** Deliveries a job never finished stay queued only this long; then the sweep fails them. */
export const DELIVERY_MAX_AGE_HOURS = 6;

/**
 * Sweep for the worker (every 10 minutes): a delivery whose job expired,
 * crashed or was dead-lettered never reaches the handler's final attempt,
 * so its sealed link would stay. This fails and wipes it, with an audit row.
 */
export async function expireStaleDeliveries(
  db: Db,
  hours = DELIVERY_MAX_AGE_HOURS,
): Promise<number> {
  const actor = systemActor("worker:notifications.sweep", [], { requestId: newId() });
  return db.transaction(async (tx) => {
    const ids = await expireQueued(tx, hours);
    for (const id of ids) {
      await recordAudit(tx, actor, {
        action: "notifications.delivery.failed",
        entityType: "delivery",
        entityId: id,
        reason: "expired before it was sent",
      });
    }
    return ids.length;
  });
}

function describe(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.split("\nparams:")[0]!.slice(0, 500);
}
