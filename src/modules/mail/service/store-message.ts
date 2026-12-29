/**
 * Storing one message of a synced mailbox (ADR-065), the same for Gmail and
 * Zoho: parsed, linked to its conversation and to clients, and counted.
 */
import { recordAudit } from "@/modules/audit";
import { notifyUsers } from "@/modules/notifications";
import type { ActorContext } from "@/platform/actor";
import { type Db, postgresError } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";

import * as mq from "../db/mailboxes";
import * as q from "../db/sync";
import { clientLinksOf } from "../engine/rules";
import type { ClientAddressBook, RawMessage } from "../ports";
import { parseMessage } from "./parse-message";

export interface SyncRun {
  db: Db;
  ctx: ActorContext;
  mailbox: mq.MailboxRow;
  addressBook: ClientAddressBook;
  publicDomains: Set<string>;
  counts: { imported: number; updated: number; removed: number; skipped: number };
  /** New mail for a shared inbox (not old mail being copied): each conversation and who has it. */
  arrived: Map<string, string | null>;
  /** Following the mailbox, so what comes in is new. */
  following: boolean;
}

/** The message itself can't be read. */
class Unreadable extends Error {}

/**
 * Whether storing failed because of the message (malformed, or a value the
 * database refuses), so trying again changes nothing. Anything else, like a
 * lost database connection, must stop the run: skipping would lose the message.
 */
export function isMessageFault(error: unknown): boolean {
  if (error instanceof Unreadable) return true;
  // Data errors, a value a column refuses, and one too large for an index. Not the
  // other broken constraints: a client deleted meanwhile is gone on the next run.
  return /^(22|23502|23514|54)/.test(postgresError(error)?.code ?? "");
}

/** Parses and stores one message with its thread, people, attachments and client links. */
export async function storeMessage(run: SyncRun, source: RawMessage): Promise<void> {
  const parsed = await parseMessage({
    raw: source.raw,
    labelIds: source.labelIds,
    internalDate: source.internalDate,
    mailboxAddress: run.mailbox.address,
  }).catch((cause: unknown) => {
    throw new Unreadable("the message could not be parsed", { cause });
  });
  const addresses = [...new Set(parsed.participants.map((p) => p.address))];
  const matches = await run.addressBook.match(run.db, run.ctx, addresses, run.publicDomains);
  const links = clientLinksOf(addresses, run.mailbox.address, matches);

  const shared = run.mailbox.kind === "shared";
  const inInbox = source.labelIds.includes("INBOX") && !parsed.trashed;
  const incoming = shared && inInbox && parsed.direction === "in";
  const stored = await run.db.transaction(async (tx) => {
    const threadId = await q.upsertThread(tx, {
      id: newId(),
      mailboxId: run.mailbox.id,
      gmailThreadId: source.threadId,
      subject: parsed.subject,
      lastMessageAt: parsed.sentAt,
      // Only what waits in the inbox is work; old filed mail starts closed.
      status: shared ? (inInbox ? "open" : "done") : null,
    });
    const messageId = newId();
    const inserted = await q.insertMessage(tx, {
      id: messageId,
      threadId,
      mailboxId: run.mailbox.id,
      gmailId: source.id,
      rfcMessageId: parsed.rfcMessageId,
      direction: parsed.direction,
      sentAt: parsed.sentAt,
      fromName: parsed.fromName,
      subject: parsed.subject,
      snippet: parsed.snippet,
      bodyText: parsed.bodyText,
      bodyHtml: parsed.bodyHtml,
      sizeBytes: source.raw.length,
      labelIds: source.labelIds,
      unread: parsed.unread,
      trashed: parsed.trashed,
    });
    if (!inserted) return null;
    await q.insertParticipants(
      tx,
      parsed.participants.map((p) => ({ messageId, ...p })),
    );
    await q.insertAttachments(
      tx,
      parsed.attachments.map((a) => ({
        id: newId(),
        messageId,
        // The part's position: fetching re-reads the raw message and takes this part.
        gmailAttachmentId: `part:${a.part}`,
        contentId: a.contentId,
        filename: a.filename,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
        state: a.state,
      })),
    );
    await q.insertThreadClients(tx, threadId, links);
    if (!incoming) return { threadId, assigneeId: null };
    const { assigneeId, reopened } = await q.reopenThread(tx, threadId);
    if (reopened) {
      await recordAudit(tx, run.ctx, {
        action: "mail.thread.reopen",
        entityType: "mail_thread",
        entityId: threadId,
        before: { status: "done", assigneeId },
        after: { status: assigneeId === null ? "open" : "assigned", assigneeId },
      });
    }
    return { threadId, assigneeId };
  });
  if (!stored) return;
  run.counts.imported += 1;
  if (incoming && run.following) run.arrived.set(stored.threadId, stored.assigneeId);
}

/**
 * The bell for a run's new mail in a shared inbox: whoever has the
 * conversation, else one notice for all members however many came. No subject
 * or address: notices also go to Telegram.
 */
export async function tellMembers(run: SyncRun): Promise<void> {
  if (run.arrived.size === 0) return;
  const mailboxId = run.mailbox.id;
  await run.db.transaction(async (tx) => {
    let waiting = 0;
    for (const [threadId, assigneeId] of run.arrived) {
      const told =
        assigneeId !== null &&
        (await notifyUsers(tx, run.ctx, {
          template: "mail.thread.answered",
          userIds: [assigneeId],
          data: { threadId },
        })) > 0;
      // Nobody has it, or whoever does no longer works here: everyone hears of it.
      if (!told) waiting += 1;
    }
    if (waiting === 0) return;
    await notifyUsers(tx, run.ctx, {
      template: "mail.inbox.received",
      userIds: (await mq.selectMembers(tx, [mailboxId])).map((r) => r.userId),
      data: { mailboxId, count: waiting },
    });
  });
}
