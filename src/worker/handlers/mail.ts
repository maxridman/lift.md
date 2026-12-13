import type { Job } from "pg-boss";
import { z } from "zod";

import { type MailboxGateway, runConnect, runRevoke } from "@/modules/mail";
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
