import type { Job } from "pg-boss";
import { z } from "zod";

import {
  type ClientAddressBook,
  listMailboxesToSync,
  type MailboxGateway,
  runConnect,
  runModify,
  runRevoke,
  runSync,
} from "@/modules/mail";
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
// The sync also reads register addresses to link mail to clients.
const syncActor = (requestId: string) =>
  systemActor("worker:mail.sync", ["mail.connect", "register.read"], { requestId });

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
