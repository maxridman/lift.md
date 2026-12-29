/**
 * The sync of one mailbox (job `mail.sync`), and how it goes for Gmail
 * (ADR-065; Zoho: service/sync-imap.ts): a mailbox's mail is copied from
 * Gmail into the mail tables. A new mailbox first imports the last 90 days
 * (backfill), a batch per run; after that each run follows Gmail's history
 * from the stored cursor. An expired cursor starts the backfill again, which
 * stores nothing twice. Google is reached only from the worker.
 */
import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";

import * as mq from "../db/mailboxes";
import * as q from "../db/sync";
import { BACKFILL_DAYS } from "../engine/model";
import { flagsOf, shouldImport } from "../engine/rules";
import {
  type ClientAddressBook,
  gatewayErrorCode,
  type HistoryChange,
  type MailboxClient,
} from "../ports";
import { gmailOf, imapOf, type MailServers } from "./mail-client";
import { isMessageFault, type SyncRun, storeMessage, tellMembers } from "./store-message";
import { type FolderStates, syncImap } from "./sync-imap";

export interface SyncDeps extends MailServers {
  addressBook: ClientAddressBook;
  /** New messages imported at most per run (default 100). */
  batch?: number;
  now?: () => Date;
  /** What Zoho's folders looked like at the last run, kept by the worker between runs. */
  folderStates?: FolderStates;
}

export type SyncOutcome =
  | { outcome: "skipped" }
  | { outcome: "failed"; code: string }
  | {
      outcome: "backfilling" | "synced";
      imported: number;
      updated: number;
      removed: number;
      /** Messages that could not be read or stored (left in the mailbox, not retried). */
      skipped: number;
    };

/** The provider no longer lets us in: the owner has to connect again. */
const FATAL = new Set(["invalid_grant", "refused", "imap_off"]);
const BACKFILL_QUERY = `newer_than:${BACKFILL_DAYS}d`;
const ENTITY = "mail_mailbox";
/**
 * While the backfill runs, the stored cursor is `backfill:<historyId>`, the
 * history id taken when it started. Once it is complete, history is followed
 * from that id, so changes made in Gmail during the backfill are replayed.
 */
const BACKFILL_PREFIX = "backfill:";

interface Run extends SyncRun {
  client: MailboxClient;
  /** New messages imported at most per run. */
  batch: number;
}

/** Syncs one mailbox. Transient failures of the provider are reported, not thrown; the next run retries. */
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
  const run: SyncRun = {
    db,
    ctx,
    mailbox: m,
    addressBook: deps.addressBook,
    publicDomains: await q.selectPublicDomains(db),
    counts: { imported: 0, updated: 0, removed: 0, skipped: 0 },
    arrived: new Map(),
    following: false,
  };
  const batch = deps.batch ?? 100;

  try {
    const result =
      m.provider === "zoho"
        ? await fromImap(run, deps, sealed, batch)
        : await fromGmail(Object.assign(run, { client: gmailOf(deps, m, sealed), batch }));
    await finish(run, deps, result.cursor);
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

/** What a run leaves behind: the cursor to store (undefined keeps it) and whether it read everything. */
export interface SyncStep {
  cursor: string | null | undefined;
  done: boolean;
}

async function fromImap(
  run: SyncRun,
  deps: SyncDeps,
  sealed: mq.SealedRow,
  batch: number,
): Promise<SyncStep> {
  const session = imapOf(deps, run.mailbox, sealed);
  try {
    const now = (deps.now ?? (() => new Date()))();
    return await syncImap(run, { session, batch, now, states: deps.folderStates });
  } finally {
    await session.close();
  }
}

async function fromGmail(run: Run): Promise<SyncStep> {
  const { historyId } = run.mailbox;
  if (historyId === null) {
    const start = (await run.client.profile()).historyId;
    // Kept before importing anything, so a run cut short resumes from the same start.
    await q.recordSync(run.db, run.mailbox.id, { historyId: `${BACKFILL_PREFIX}${start}` });
    return backfill(run, start);
  }
  if (historyId.startsWith(BACKFILL_PREFIX)) {
    return backfill(run, historyId.slice(BACKFILL_PREFIX.length));
  }
  run.following = true;
  return follow(run, historyId);
}

/**
 * One backfill step: imports up to a batch of the 90 days' messages it doesn't
 * hold yet, newest first. When a pass finds nothing new, history is followed
 * from where the backfill started (`start`), which replays every change made
 * in Gmail meanwhile; replaying is harmless.
 */
async function backfill(run: Run, start: string): Promise<SyncStep> {
  const limit = run.batch;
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
async function follow(run: Run, cursor: string): Promise<SyncStep> {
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

  const limit = run.batch;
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
 * email never stops the mailbox's sync; every other failure throws, and the
 * next run tries the message again.
 */
async function importMessage(run: Run, gmailId: string): Promise<void> {
  try {
    const raw = await run.client.getRaw(gmailId);
    if (shouldImport(raw.labelIds)) await storeMessage(run, raw);
  } catch (error) {
    // Deleted in Gmail between the listing and now.
    if (gatewayErrorCode(error) === "not_found") return;
    if (!isMessageFault(error)) throw error;
    run.counts.skipped += 1;
  }
}

/** Stores the cursor and sync time, with one audit row for a run that changed anything. */
async function finish(run: SyncRun, deps: SyncDeps, cursor: string | null | undefined) {
  const at = (deps.now ?? (() => new Date()))();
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
