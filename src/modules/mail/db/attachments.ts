import { and, eq, inArray } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import type { AttachmentState } from "../engine/model";
import { attachment, message } from "./schema";

/** Attachments with the message and mailbox they came in (service/attachments.ts). */
export async function selectAttachmentsWithMail(db: DbExecutor, ids: readonly string[]) {
  if (ids.length === 0) return [];
  return db
    .select({
      id: attachment.id,
      messageId: attachment.messageId,
      mailboxId: message.mailboxId,
      threadId: message.threadId,
      gmailMessageId: message.gmailId,
      gmailAttachmentId: attachment.gmailAttachmentId,
      contentId: attachment.contentId,
      filename: attachment.filename,
      mimeType: attachment.mimeType,
      sizeBytes: attachment.sizeBytes,
      fileId: attachment.fileId,
      state: attachment.state,
    })
    .from(attachment)
    .innerJoin(message, eq(message.id, attachment.messageId))
    .where(inArray(attachment.id, [...ids]));
}
export type AttachmentWithMail = Awaited<ReturnType<typeof selectAttachmentsWithMail>>[number];

/** Settles an attachment still in Gmail; false when another run did it first. */
export async function settleAttachment(
  db: DbExecutor,
  id: string,
  set: { state: "stored"; fileId: string } | { state: Exclude<AttachmentState, "stored"> },
): Promise<boolean> {
  const rows = await db
    .update(attachment)
    .set(set)
    .where(and(eq(attachment.id, id), eq(attachment.state, "remote")))
    .returning({ id: attachment.id });
  return rows.length === 1;
}
