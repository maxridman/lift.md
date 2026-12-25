import type { Job } from "pg-boss";
import { z } from "zod";

import {
  type ClientAddressBook,
  failStuckOutgoing,
  listMailboxesToSync,
  type MailboxGateway,
  runConnect,
  runFetchAttachments,
  runModify,
  runRevoke,
  runSend,
  runSync,
} from "@/modules/mail";
import type { ObjectStorage } from "@/modules/documents";
import { systemActor } from "@/platform/actor";
import type { SecretBox } from "@/platform/crypto";
import type { Db } from "@/platform/db/transaction";

/**
 * Mail jobs (M9, ADR-065, docs/ARCHITECTURE.md section 3.5). They run as the
 * worker with `mail.connect` only; Google is reached only from here.
 */
const messageSchema = z.object({
  eventId: z.uuid(),
  type: z.string().optional(),
  payload: z.unknown(),
  occurredAt: z.iso.datetime().optional(),
});
type JobLike = Pick<Job<unknown>, "data">;

const actorFor = (job: string, eventId: string) =>
  systemActor(`worker:${job}`, ["mail.connect"], { requestId: eventId });
// The sync also reads register addresses to link mail to clients, and rings the bell of
// a shared inbox's members (notices go to holders of mail.inbox.read).
const syncActor = (requestId: string) =>
  systemActor("worker:mail.sync", ["mail.connect", "register.read", "mail.inbox.read"], {
    requestId,
  });

/** `mail.connect`: exchanges an authorized code and stores the sealed token. */
export function connectMailboxHandler(db: Db, deps: { box: SecretBox; gateway: MailboxGateway }) {
  return async (job: JobLike) => {
    const { eventId, payload } = messageSchema.parse(job.data);
    const { codeId } = z.object({ codeId: z.uuid() }).loose().parse(payload);
    return runConnect(db, actorFor("mail.connect", eventId), deps, { codeId });
  };
}

/** `mail.revoke`: revokes and deletes a disconnected mailbox's token. */
export function revokeMailboxHandler(db: Db, deps: { box: SecretBox; gateway: MailboxGateway }) {
  return async (job: JobLike) => {
    const { eventId, payload } = messageSchema.parse(job.data);
    const { mailboxId } = z.object({ mailboxId: z.uuid() }).loose().parse(payload);
    return runRevoke(db, actorFor("mail.revoke", eventId), deps, { mailboxId });
  };
}

/** `mail.sync-round` (every minute): one `mail.sync` job per active mailbox. */
export function syncRoundHandler(
  db: Db,
  send: (mailboxId: string) => Promise<unknown>,
  requestId: () => string,
) {
  return async () => {
    const ids = await listMailboxesToSync(db, syncActor(requestId()));
    // One failed send must not keep the other mailboxes from syncing.
    const sent = await Promise.allSettled(ids.map((id) => send(id)));
    return { mailboxes: ids.length, failed: sent.filter((r) => r.status === "rejected").length };
  };
}

/** `mail.sync`: copies one mailbox's new mail from Gmail. */
export function syncMailboxHandler(
  db: Db,
  deps: { box: SecretBox; gateway: MailboxGateway; addressBook: ClientAddressBook },
  requestId: () => string,
) {
  return async (job: JobLike) => {
    const { mailboxId } = z.object({ mailboxId: z.uuid() }).parse(job.data);
    return runSync(db, syncActor(requestId()), deps, { mailboxId });
  };
}

/** `mail.modify`: applies a thread's read, archive or trash change in Gmail. */
export function modifyMailHandler(db: Db, deps: { box: SecretBox; gateway: MailboxGateway }) {
  return async (job: JobLike) => {
    const { eventId, payload } = messageSchema.parse(job.data);
    return runModify(db, actorFor("mail.modify", eventId), deps, payload);
  };
}

/** `mail.fetch-attachments`: copies the opened attachments of a message into the file storage. */
export function fetchAttachmentsHandler(
  db: Db,
  deps: { box: SecretBox; gateway: MailboxGateway; storage: ObjectStorage },
) {
  return async (job: JobLike) => {
    const { eventId, payload } = messageSchema.parse(job.data);
    return runFetchAttachments(db, actorFor("mail.fetch-attachments", eventId), deps, payload);
  };
}

/** `mail.send`: sends a message written here; then its mailbox is synced, so it shows at once. */
export function sendMailHandler(
  db: Db,
  deps: {
    box: SecretBox;
    gateway: MailboxGateway;
    storage: ObjectStorage;
    sync: (mailboxId: string) => Promise<unknown>;
  },
  retryLimit: number,
) {
  return async (job: Pick<Job<unknown>, "data" | "retryCount">) => {
    const { eventId, payload } = messageSchema.parse(job.data);
    const result = await runSend(db, actorFor("mail.send", eventId), deps, payload, {
      lastAttempt: job.retryCount >= retryLimit,
    });
    // It was sent: a sync that can't be queued only waits for the next round.
    if (result.outcome === "sent") await deps.sync(result.mailboxId).catch(() => undefined);
    return result.outcome === "failed"
      ? { outcome: result.outcome, code: result.code }
      : { outcome: result.outcome };
  };
}

/** Sweep: messages whose send job was lost are marked failed and their writers told. */
export function sweepStuckMail(db: Db, requestId: string): Promise<number> {
  return failStuckOutgoing(db, actorFor("mail.sweep", requestId));
}
