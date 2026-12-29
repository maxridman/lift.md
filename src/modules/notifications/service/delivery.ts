import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ObjectStorage, readStoredFile } from "@/modules/documents";
import { type ActorContext, systemActor } from "@/platform/actor";
import type { SecretBox } from "@/platform/crypto";
import type { Db, DbExecutor, Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit, markProcessed } from "@/platform/outbox";

import {
  type DeliveryRow,
  expireDelivery,
  expireQueued,
  insertDelivery,
  lockDelivery,
  markAttemptFailed,
  markSent,
} from "../db/delivery";
import type { MailAttachment, MailMessage, Mailer, SmsGatewayFactory } from "../ports";
import {
  DOCUMENT_TEMPLATES,
  type DocumentLocale,
  isDocumentTemplate,
  MAX_ATTACHMENT_BYTES,
  renderDocumentEmail,
} from "./documents";
import { notifyPermissionHolders } from "./inbox";
import {
  type AuthEmailValues,
  type AuthTemplate,
  isSmsTemplate,
  renderAuthEmail,
  renderAuthSms,
  type SmsTemplate,
  SMS_TEMPLATES,
} from "./render";
import { openSmsCredentials } from "./sms";

/**
 * Auth emails (docs/ARCHITECTURE.md section 3.5, `notifications.deliver`).
 * The request only stores the delivery, with its link sealed, and emits an
 * event; the worker sends it. No email leaves inside a user request.
 */
export const DELIVERY_REQUESTED = "notifications.delivery.requested.v1";
export const DELIVER_SUBSCRIBER = "notifications.deliver";
/** A message to a client (ADR-086): its subject and text are stored in `data`, not rendered. */
export const CLIENT_MESSAGE_TEMPLATE = "client.message";
const clientMessageData = z.object({
  subject: z.string().min(1).max(300).optional(),
  text: z.string().min(1).max(2000),
});

const recipientFields = {
  recipient: z.email().max(320),
  locale: z.enum(["ro", "ru", "en"]),
};
const linkSecret = z.object({
  link: z.url({ protocol: /^https?$/ }).max(2000),
  hours: z
    .number()
    .int()
    .min(1)
    .max(24 * 30),
});
/** A one-time sign-in code (2FA by email, Phase 5): six digits, valid for minutes, never logged. */
const codeSecret = z.object({
  code: z.string().regex(/^[0-9]{6}$/),
  minutes: z.number().int().min(1).max(30),
});
const linkTemplates = ["identity.set_password", "identity.reset_password"] as const;
const requestSchema = z.discriminatedUnion("template", [
  z.object({ template: z.enum(linkTemplates), ...recipientFields, ...linkSecret.shape }),
  z.object({
    template: z.literal("identity.two_factor_code"),
    ...recipientFields,
    ...codeSecret.shape,
  }),
]);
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
  const secret =
    request.template === "identity.two_factor_code"
      ? { code: request.code, minutes: request.minutes }
      : { link: request.link, hours: request.hours };
  const sealed = box.seal(JSON.stringify(secret), `delivery:${id}`);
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

const smsRecipientFields = {
  /** E.164, the same rule as identity.user.phone_number. */
  recipient: z.string().regex(/^\+[1-9][0-9]{6,14}$/),
  locale: z.enum(["ro", "ru", "en"]),
};
const smsRequestSchema = z.discriminatedUnion("template", [
  z.object({
    template: z.enum(["identity.two_factor_code", "identity.phone_check_code"]),
    ...smsRecipientFields,
    ...codeSecret.shape,
  }),
  /** A set-password link by SMS (Max 2026-12-29, ADR-069): sent beside the email. */
  z.object({ template: z.enum(linkTemplates), ...smsRecipientFields, ...linkSecret.shape }),
]);
export type AuthSmsRequest = z.input<typeof smsRequestSchema>;

/**
 * Queues a code or a set-password link by SMS in the caller's transaction (Phase 5, ADR-069), sealed
 * like an emailed code; the worker sends it through the sms.md account saved
 * under Admin, SMS. Does not authorize: identity calls it from its own checked
 * flows (the sign-in code step, a user confirming their own phone).
 */
export async function requestAuthSms(
  tx: DbExecutor,
  ctx: ActorContext | null,
  input: AuthSmsRequest,
  box: SecretBox,
): Promise<string> {
  const request = smsRequestSchema.parse(input);
  const id = newId();
  const secret =
    "code" in request
      ? { code: request.code, minutes: request.minutes }
      : { link: request.link, hours: request.hours };
  const sealed = box.seal(JSON.stringify(secret), `delivery:${id}`);
  await insertDelivery(tx, {
    id,
    template: request.template,
    channel: "sms",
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

/** Opens and checks the sealed link or code; any failure has one fixed message, so no fragment leaks into last_error. */
function openSecret(box: SecretBox, row: DeliveryRow): AuthEmailValues {
  const isLink = (linkTemplates as readonly string[]).includes(row.template);
  const secretSchema = isLink ? linkSecret : codeSecret;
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
  deps: { mailer: Mailer; box: SecretBox; storage?: ObjectStorage; sms?: SmsGatewayFactory },
  job: DeliverJob,
): Promise<DeliverOutcome> {
  const actor = systemActor("worker:notifications.deliver", [], { requestId: job.eventId });
  try {
    return await db.transaction(async (tx) => {
      if (!(await markProcessed(tx, DELIVER_SUBSCRIBER, job.eventId))) return "duplicate";
      const row = await lockDelivery(tx, job.deliveryId);
      if (!row || row.status !== "queued") return "skipped";
      if (row.channel === "sms") return await sendSms(tx, deps, row, actor);
      let message: MailMessage;
      if (row.template === CLIENT_MESSAGE_TEMPLATE) {
        const data = clientMessageData.parse(row.data);
        message = { to: row.recipient, subject: data.subject ?? "lift.md", text: data.text };
      } else if (row.attachments && isDocumentTemplate(row.template)) {
        message = await documentMessage(db, deps, row, job.eventId);
      } else if (row.secretCiphertext) {
        const secret = openSecret(deps.box, row);
        // A sign-in code the user no longer waits for is never sent (the worker was slow or down).
        if ("minutes" in secret && Date.now() - row.createdAt.getTime() > secret.minutes * 60_000) {
          await expireDelivery(tx, row.id);
          return "skipped";
        }
        const mail = renderAuthEmail(
          row.template as AuthTemplate,
          row.locale as "ro" | "ru" | "en",
          secret,
        );
        message = { to: row.recipient, ...mail };
      } else {
        return "skipped";
      }
      await deps.mailer.send(message);
      await markSent(tx, row.id);
      await recordAudit(tx, actor, {
        action: "notifications.delivery.sent",
        entityType: "delivery",
        entityId: row.id,
        after: {
          template: row.template,
          channel: row.channel,
          ...(message.attachments ? { attachments: message.attachments.length } : {}),
        },
      });
      return "sent";
    });
  } catch (error) {
    // A refusal that a retry cannot fix (sms.md: bad token, sender or number) fails at once.
    const permanent =
      typeof error === "object" &&
      error !== null &&
      (error as { permanent?: unknown }).permanent === true;
    const final = permanent || job.retryCount >= job.retryLimit;
    await db.transaction(async (tx) => {
      const attempts = await markAttemptFailed(tx, job.deliveryId, describe(error), final);
      if (final && attempts !== undefined) {
        await recordAudit(tx, actor, {
          action: "notifications.delivery.failed",
          entityType: "delivery",
          entityId: job.deliveryId,
          after: { attempts },
        });
        await ringFailure(tx, job);
      }
    });
    throw error;
  }
}

/** A code by SMS: opened, checked for age, sent through the stored sms.md account. */
async function sendSms(
  tx: Tx,
  deps: { box: SecretBox; sms?: SmsGatewayFactory },
  row: DeliveryRow,
  actor: ActorContext,
): Promise<DeliverOutcome> {
  if (row.template === CLIENT_MESSAGE_TEMPLATE) {
    const { text } = clientMessageData.parse(row.data);
    return sendSmsText(tx, deps, row, actor, text);
  }
  if (!isSmsTemplate(row.template) || !row.secretCiphertext) return "skipped";
  const secret = openSecret(deps.box, row);
  const validMs = "code" in secret ? secret.minutes * 60_000 : secret.hours * 3_600_000;
  if (Date.now() - row.createdAt.getTime() > validMs) {
    await expireDelivery(tx, row.id);
    return "skipped";
  }
  const text = renderAuthSms(row.template, row.locale as "ro" | "ru" | "en", secret);
  return sendSmsText(tx, deps, row, actor, text);
}

/** Sends one text through the stored sms.md account and marks the delivery sent. */
async function sendSmsText(
  tx: Tx,
  deps: { box: SecretBox; sms?: SmsGatewayFactory },
  row: DeliveryRow,
  actor: ActorContext,
  text: string,
): Promise<DeliverOutcome> {
  const credentials = await openSmsCredentials(tx, deps.box);
  if (!deps.sms || !credentials) throw new Error("SMS is not set up");
  const { providerId } = await deps.sms(credentials).send({ to: row.recipient, text });
  await markSent(tx, row.id);
  await recordAudit(tx, actor, {
    action: "notifications.delivery.sent",
    entityType: "delivery",
    entityId: row.id,
    after: { template: row.template, channel: row.channel, providerId: providerId.slice(0, 64) },
  });
  return "sent";
}

/**
 * A document email: text from the stored data, files read from the owner
 * module's storage under the template's read permission (never more than
 * MAX_ATTACHMENT_BYTES together; each file is checked against its hash).
 */
async function documentMessage(
  db: Db,
  deps: { storage?: ObjectStorage },
  row: DeliveryRow,
  requestId: string,
): Promise<MailMessage> {
  if (!deps.storage) throw new Error("document email without storage");
  const spec = DOCUMENT_TEMPLATES[row.template as keyof typeof DOCUMENT_TEMPLATES];
  const reader = systemActor("worker:notifications.deliver", [spec.read], { requestId });
  const mail = renderDocumentEmail(
    row.template as keyof typeof DOCUMENT_TEMPLATES,
    row.locale as DocumentLocale,
    row.data,
  );
  const attachments: MailAttachment[] = [];
  let left = MAX_ATTACHMENT_BYTES;
  for (const { fileId } of row.attachments ?? []) {
    const file = await readStoredFile(db, reader, deps.storage, {
      fileId,
      ownerModule: spec.ownerModule,
      permission: spec.read,
      maxBytes: left,
      // Leaves the platform: scanned files only (ADR-063).
      servable: true,
    });
    left -= file.bytes.byteLength;
    attachments.push({
      filename: file.originalName,
      content: file.bytes,
      contentType: file.mimeType,
    });
  }
  return {
    to: row.recipient,
    subject: mail.subject,
    text: mail.text,
    replyTo: mail.replyTo,
    attachments,
  };
}

/** A document email that gave up rings its template's bell to whoever may send it. */
async function ringFailure(tx: Tx, job: DeliverJob): Promise<void> {
  const row = await lockDelivery(tx, job.deliveryId);
  if (!row || !isDocumentTemplate(row.template)) return;
  const spec = DOCUMENT_TEMPLATES[row.template];
  const ctx = systemActor("worker:notifications.deliver", [spec.send], { requestId: job.eventId });
  const reference = typeof row.data?.reference === "string" ? row.data.reference : "—";
  await notifyPermissionHolders(tx, ctx, {
    template: spec.failed,
    data: {
      reference: reference.slice(0, 60),
      ...(row.relatedType === "billing.statement" && row.relatedId
        ? { statementId: row.relatedId }
        : {}),
    },
  });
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

/** The error kept on the row: no SQL parameters and no email address (a server reply may quote one). */
function describe(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message
    .split("\nparams:")[0]!
    .replace(/[^\s<>"'@]+@[^\s<>"']+/g, "<address>")
    .slice(0, 500);
}
