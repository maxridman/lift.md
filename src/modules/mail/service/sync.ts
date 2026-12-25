/**
 * The Gmail sync (ADR-065, job `mail.sync`): a mailbox's mail is copied from
 * Gmail into the mail tables. A new mailbox first imports the last 90 days
 * (backfill), a batch per run; after that each run follows Gmail's history
 * from the stored cursor. An expired cursor starts the backfill again, which
 * stores nothing twice. Google is reached only from the worker.
 */
import { recordAudit } from "@/modules/audit";
import { notifyUsers } from "@/modules/notifications";
import { type ActorContext, authorize } from "@/platform/actor";
import type { SecretBox } from "@/platform/crypto";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";

import * as mq from "../db/mailboxes";
import * as q from "../db/sync";
import { BACKFILL_DAYS } from "../engine/model";
import { clientLinksOf, flagsOf, shouldImport } from "../engine/rules";
import {
  type ClientAddressBook,
  gatewayErrorCode,
  type HistoryChange,
  type MailboxClient,
  type MailboxGateway,
} from "../ports";
import { secretContext } from "./mailboxes";
import { parseMessage } from "./parse-message";

export interface SyncDeps {
  box: SecretBox;
  gateway: Pick<MailboxGateway, "forMailbox">;
  addressBook: ClientAddressBook;
  /** New messages imported at most per run (default 100). */
  batch?: number;
  now?: () => Date;
}

export type SyncOutcome =
  | { outcome: "skipped" }
  | { outcome: "failed"; code: string }
  | {
      outcome: "backfilling" | "synced";
      imported: number;
      updated: number;
      removed: number;
      /** Messages that could not be read or stored (left in Gmail, not retried). */
      skipped: number;
    };

/** Google no longer accepts the token: the owner has to connect again. */
const FATAL = new Set(["invalid_grant", "refused"]);
const BACKFILL_QUERY = `newer_than:${BACKFILL_DAYS}d`;
const ENTITY = "mail_mailbox";
/**
 * While the backfill runs, the stored cursor is `backfill:<historyId>`, the
 * history id taken when it started. Once it is complete, history is followed
 * from that id, so changes made in Gmail during the backfill are replayed.
 */
const BACKFILL_PREFIX = "backfill:";

interface Run {
  db: Db;
  ctx: ActorContext;
  deps: SyncDeps;
  mailbox: mq.MailboxRow;
  client: MailboxClient;
  publicDomains: Set<string>;
  counts: { imported: number; updated: number; removed: number; skipped: number };
  /** New mail for a shared inbox (not old mail being copied): each conversation and who has it. */
  arrived: Map<string, string | null>;
  /** Following Gmail's history, so what comes in is new. */
  following: boolean;
}

/** Syncs one mailbox. Transient Google failures are reported, not thrown; the next run retries. */
export async function runSync(
  db: Db,
  ctx: ActorContext,
  deps: SyncDeps,
  input: { mailboxId: string },
): Promise<SyncOutcome> {
  authorize(ctx, "mail.connect");
  const m = await mq.selectMailbox(db, input.mailboxId);
  if (!m || m.status !== "active") return { outcome: "skipped" };
  const sealed = await mq.selectSecret(db, m.id);
  if (!sealed) return { outcome: "skipped" };
  const client = deps.gateway.forMailbox(deps.box.open(sealed, secretContext(m.id)));
  const run: Run = {
    db,
    ctx,
    deps,
    mailbox: m,
    client,
    publicDomains: await q.selectPublicDomains(db),
    counts: { imported: 0, updated: 0, removed: 0, skipped: 0 },
    arrived: new Map(),
    following: false,
  };

  try {
    let result;
    if (m.historyId === null) {
      const start = (await client.profile()).historyId;
      // Kept before importing anything, so a run cut short resumes from the same start.
      await q.recordSync(db, m.id, { historyId: `${BACKFILL_PREFIX}${start}` });
      result = await backfill(run, start);
    } else if (m.historyId.startsWith(BACKFILL_PREFIX)) {
      result = await backfill(run, m.historyId.slice(BACKFILL_PREFIX.length));
    } else {
      run.following = true;
      result = await follow(run, m.historyId);
    }
    await finish(run, result.cursor);
    return { outcome: result.done ? "synced" : "backfilling", ...run.counts };
  } catch (error) {
    const code = gatewayErrorCode(error);
    if (code === null) throw error;
    if (FATAL.has(code)) {
      await db.transaction(async (tx) => {
        if (!(await q.failMailbox(tx, m.id, code))) return;
        await recordAudit(tx, ctx, {
          action: "mail.mailbox.sync_failed",
          entityType: ENTITY,
          entityId: m.id,
          before: { status: "active" },
          after: { status: "error", errorCode: code },
        });
      });
    }
    return { outcome: "failed", code };
  } finally {
    // Also after a failure: what came in before it is stored, and the next run won't ring for it.
    await tellMembers(run);
  }
}

/**
 * One backfill step: imports up to a batch of the 90 days' messages it doesn't
 * hold yet, newest first. When a pass finds nothing new, history is followed
 * from where the backfill started (`start`), which replays every change made
 * in Gmail meanwhile; replaying is harmless.
 */
async function backfill(
  run: Run,
  start: string,
): Promise<{ cursor: string | null | undefined; done: boolean }> {
  const limit = run.deps.batch ?? 100;
  let pageToken: string | undefined;
  do {
    const page = await run.client.listMessages(BACKFILL_QUERY, pageToken);
    const known = await q.selectKnownGmailIds(
      run.db,
      run.mailbox.id,
      page.messages.map((p) => p.id),
    );
    for (const ref of page.messages) {
      if (known.has(ref.id)) continue;
      if (run.counts.imported >= limit) return { cursor: undefined, done: false };
      await importMessage(run, ref.id);
    }
    pageToken = page.nextPageToken ?? undefined;
  } while (pageToken);
  return run.counts.imported === 0
    ? { cursor: start, done: true }
    : { cursor: undefined, done: false };
}

/**
 * Follows Gmail's history. The cursor moves only once every change of the
 * read pages is applied; a run cut short by the batch limit reads the same
 * history again next time (applying it twice changes nothing).
 */
async function follow(
  run: Run,
  cursor: string,
): Promise<{ cursor: string | null | undefined; done: boolean }> {
  const changes: HistoryChange[] = [];
  let latest = cursor;
  let pageToken: string | undefined;
  try {
    do {
      const page = await run.client.listHistory(cursor, pageToken);
      changes.push(...page.changes);
      latest = page.historyId;
      pageToken = page.nextPageToken ?? undefined;
    } while (pageToken);
  } catch (error) {
    // Google keeps about a week of history: import the 90 days again instead.
    if (gatewayErrorCode(error) === "cursor_expired") return { cursor: null, done: true };
    throw error;
  }

  const limit = run.deps.batch ?? 100;
  // The last change of each message decides; additions keep their order.
  const last = new Map<string, HistoryChange>();
  for (const c of changes) last.set(c.messageId, c);
  const known = await q.selectKnownGmailIds(run.db, run.mailbox.id, [...last.keys()]);
  for (const c of last.values()) {
    if (c.kind === "deleted") {
      if (await q.removeMessage(run.db, run.mailbox.id, c.messageId)) run.counts.removed += 1;
      continue;
    }
    if (known.has(c.messageId)) {
      if (c.kind === "labels") await relabel(run, c.messageId, c.labelIds);
      continue;
    }
    // New, or a known label change of a message not held (e.g. moved out of spam).
    if (c.kind === "labels" && !shouldImport(c.labelIds)) continue;
    if (run.counts.imported >= limit) return { cursor: undefined, done: false };
    await importMessage(run, c.messageId);
  }
  return { cursor: latest, done: true };
}

async function relabel(run: Run, gmailId: string, labelIds: string[]) {
  if (!shouldImport(labelIds)) {
    // Gmail now files it as spam or a draft: it leaves the platform.
    if (await q.removeMessage(run.db, run.mailbox.id, gmailId)) run.counts.removed += 1;
    return;
  }
  const changed = await q.updateMessageLabels(run.db, run.mailbox.id, gmailId, {
    labelIds,
    ...flagsOf(labelIds),
  });
  if (changed) run.counts.updated += 1;
}

/**
 * Imports one message. A message that can't be parsed or stored (malformed
 * MIME, a value the database refuses) is skipped and counted, so one bad
 * email never stops the mailbox's sync; Google's own failures still throw.
 */
async function importMessage(run: Run, gmailId: string): Promise<void> {
  try {
    await storeMessage(run, gmailId);
  } catch (error) {
    if (gatewayErrorCode(error) !== null) throw error;
    run.counts.skipped += 1;
  }
}

/** Fetches, parses and stores one message with its thread, people, attachments and client links. */
async function storeMessage(run: Run, gmailId: string): Promise<void> {
  let raw;
  try {
    raw = await run.client.getRaw(gmailId);
  } catch (error) {
    // Deleted in Gmail between the listing and now.
    if (gatewayErrorCode(error) === "not_found") return;
    throw error;
  }
  if (!shouldImport(raw.labelIds)) return;
  const parsed = await parseMessage({
    raw: raw.raw,
    labelIds: raw.labelIds,
    internalDate: raw.internalDate,
    mailboxAddress: run.mailbox.address,
  });
  const addresses = [...new Set(parsed.participants.map((p) => p.address))];
  const matches = await run.deps.addressBook.match(run.db, run.ctx, addresses, run.publicDomains);
  const links = clientLinksOf(addresses, run.mailbox.address, matches);

  const shared = run.mailbox.kind === "shared";
  const inInbox = raw.labelIds.includes("INBOX") && !parsed.trashed;
  const incoming = shared && inInbox && parsed.direction === "in";
  const stored = await run.db.transaction(async (tx) => {
    const threadId = await q.upsertThread(tx, {
      id: newId(),
      mailboxId: run.mailbox.id,
      gmailThreadId: raw.threadId,
      subject: parsed.subject,
      lastMessageAt: parsed.sentAt,
      // Only what waits in the Gmail inbox is work; old filed mail starts closed.
      status: shared ? (inInbox ? "open" : "done") : null,
    });
    const messageId = newId();
    const inserted = await q.insertMessage(tx, {
      id: messageId,
      threadId,
      mailboxId: run.mailbox.id,
      gmailId,
      rfcMessageId: parsed.rfcMessageId,
      direction: parsed.direction,
      sentAt: parsed.sentAt,
      fromName: parsed.fromName,
      subject: parsed.subject,
      snippet: parsed.snippet,
      bodyText: parsed.bodyText,
      bodyHtml: parsed.bodyHtml,
      sizeBytes: raw.raw.length,
      labelIds: raw.labelIds,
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
async function tellMembers(run: Run): Promise<void> {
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

/** Stores the cursor and sync time, with one audit row for a run that changed anything. */
async function finish(run: Run, cursor: string | null | undefined) {
  const at = (run.deps.now ?? (() => new Date()))();
  const { imported, updated, removed, skipped } = run.counts;
  await run.db.transaction(async (tx) => {
    const set = cursor === undefined ? { lastSyncAt: at } : { lastSyncAt: at, historyId: cursor };
    // A pause or disconnect meanwhile keeps its state; what was copied is still audited.
    await q.recordSync(tx, run.mailbox.id, set);
    if (imported + updated + removed + skipped === 0) return;
    await recordAudit(tx, run.ctx, {
      action: "mail.mailbox.synced",
      entityType: ENTITY,
      entityId: run.mailbox.id,
      before: null,
      after: { imported, updated, removed, skipped },
    });
  });
}

/** The mailboxes a sync round covers (the scheduler enqueues one job each). */
export async function listMailboxesToSync(db: Db, ctx: ActorContext): Promise<string[]> {
  authorize(ctx, "mail.connect");
  return q.selectActiveMailboxIds(db);
}
