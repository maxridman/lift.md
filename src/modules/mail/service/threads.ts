/**
 * Reading mail and changing its Gmail state (M9 phase 4, ADR-065). A
 * personal mailbox is read only by its owner (with `mail.connect`), a shared
 * one only by its members (with `mail.inbox.read`); anyone else gets 404, a
 * Global Admin included. Read, archive and trash change the stored flags at
 * once and reach Gmail through the outbox (`mail.modify`).
 */
import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize, can } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { emit } from "@/platform/outbox";
import { Forbidden, NotFound } from "@/platform/problem";

import * as mq from "../db/mailboxes";
import * as q from "../db/threads";
import type { MailboxKind } from "../engine/model";
import { gatewayErrorCode } from "../ports";
import { THREAD_MODIFIED } from "./events";
import { secretContext, type WorkerDeps } from "./mailboxes";

export { FOLDERS, type Folder } from "../db/threads";

const PAGE = 50;

function authorizeAny(ctx: ActorContext, ...permissions: Parameters<typeof can>[1][]) {
  if (!permissions.some((p) => can(ctx, p))) throw new Forbidden(permissions.join("|"));
}

/** May this actor read the mailbox? Personal: its owner; shared: a member with `mail.inbox.read`. */
async function canRead(db: DbExecutor, ctx: ActorContext, m: mq.MailboxRow): Promise<boolean> {
  if (ctx.kind !== "user" || m.status === "disconnected") return false;
  if (m.kind === "personal") return m.ownerId === ctx.userId && can(ctx, "mail.connect");
  return can(ctx, "mail.inbox.read") && (await mq.isMember(db, m.id, ctx.userId));
}

async function readableMailbox(db: DbExecutor, ctx: ActorContext, mailboxId: string) {
  const m = await mq.selectMailbox(db, mailboxId);
  if (!m || !(await canRead(db, ctx, m))) throw new NotFound();
  return m;
}

/** The mailboxes whose mail this user reads: their own and the shared inboxes they belong to. */
async function readableMailboxes(db: DbExecutor, ctx: ActorContext) {
  if (ctx.kind !== "user") return [];
  const rows = await mq.selectMailboxesOf(db, ctx.userId);
  const out: mq.MailboxRow[] = [];
  // The same rule as canRead, so the list and the single-mailbox check never drift.
  for (const m of rows) if (await canRead(db, ctx, m)) out.push(m);
  return out;
}

export interface InboxMailbox {
  id: string;
  kind: MailboxKind;
  address: string;
  displayName: string | null;
  status: string;
  unread: number;
}

/** The user's mailboxes for the inbox picker and the menu, with unread inbox threads. */
export async function listInboxMailboxes(db: Db, ctx: ActorContext): Promise<InboxMailbox[]> {
  authorizeAny(ctx, "mail.connect", "mail.inbox.read");
  const boxes = await readableMailboxes(db, ctx);
  const unread = await q.selectUnreadCounts(
    db,
    boxes.map((b) => b.id),
  );
  return boxes
    .map((b) => ({
      id: b.id,
      kind: b.kind as MailboxKind,
      address: b.address,
      displayName: b.displayName,
      status: b.status,
      unread: unread.get(b.id) ?? 0,
    }))
    .sort((a, b) =>
      a.kind === b.kind ? a.address.localeCompare(b.address) : a.kind === "personal" ? -1 : 1,
    );
}

export interface ThreadSummary {
  id: string;
  mailboxId: string;
  subject: string;
  lastMessageAt: Date;
  status: string | null;
  assigneeId: string | null;
  unread: number;
  messages: number;
  snippet: string;
  fromName: string | null;
  fromAddress: string | null;
  clientIds: string[];
  /** Linked to clients only through a shared domain (shown highlighted, Max 2026-12-13). */
  domainOnly: boolean;
  hasAttachments: boolean;
}

const summary = (r: q.ThreadListRow): ThreadSummary => ({
  id: r.id,
  mailboxId: r.mailbox_id,
  subject: r.subject,
  lastMessageAt: new Date(r.last_message_at),
  status: r.status,
  assigneeId: r.assignee_id,
  unread: r.unread,
  messages: r.messages,
  snippet: r.snippet ?? "",
  fromName: r.from_name,
  fromAddress: r.from_address,
  clientIds: r.client_ids,
  domainOnly: r.domain_only,
  hasAttachments: r.has_attachments,
});

const cursorShape = z
  .string()
  .max(60)
  .transform((c, ctx) => {
    const [ms, id] = c.split("_");
    const at = Number(ms);
    if (!/^-?\d{1,15}$/.test(ms ?? "") || !z.uuid().safeParse(id).success) {
      ctx.addIssue({ code: "custom", message: "invalid cursor" });
      return z.NEVER;
    }
    return { at: new Date(at), id: id! };
  });

const encodeCursor = (t: ThreadSummary) => `${t.lastMessageAt.getTime()}_${t.id}`;

export const listThreadsSchema = z.object({
  mailboxId: z.uuid(),
  folder: z.enum(q.FOLDERS).default("inbox"),
  q: z.string().trim().max(200).optional(),
  cursor: cursorShape.optional(),
});

/** A page of a mailbox's threads, newest first. */
export async function listThreads(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof listThreadsSchema>,
): Promise<{ items: ThreadSummary[]; nextCursor: string | null }> {
  authorizeAny(ctx, "mail.connect", "mail.inbox.read");
  const data = listThreadsSchema.parse(input);
  await readableMailbox(db, ctx, data.mailboxId);
  const rows = await q.selectThreads(db, {
    mailboxIds: [data.mailboxId],
    folder: data.folder,
    q: data.q || undefined,
    before: data.cursor,
    limit: PAGE + 1,
  });
  const items = rows.slice(0, PAGE).map(summary);
  return { items, nextCursor: rows.length > PAGE ? encodeCursor(items.at(-1)!) : null };
}

/** The latest threads linked to a client that this user may read anyway (client page card). */
export async function listClientThreads(
  db: Db,
  ctx: ActorContext,
  input: { clientId: string; limit?: number },
): Promise<ThreadSummary[]> {
  authorize(ctx, "mail.client.read");
  const data = z
    .object({ clientId: z.uuid(), limit: z.number().int().min(1).max(PAGE).default(10) })
    .parse(input);
  const boxes = await readableMailboxes(db, ctx);
  const rows = await q.selectThreads(db, {
    mailboxIds: boxes.map((b) => b.id),
    folder: null,
    clientId: data.clientId,
    limit: data.limit,
  });
  return rows.map(summary);
}

export interface ThreadView {
  id: string;
  mailbox: { id: string; kind: MailboxKind; address: string; displayName: string | null };
  subject: string;
  status: string | null;
  assigneeId: string | null;
  version: number;
  clients: { clientId: string; match: "exact" | "domain" }[];
  canWork: boolean;
  messages: {
    id: string;
    direction: "in" | "out";
    sentAt: Date;
    fromName: string | null;
    subject: string;
    bodyText: string;
    bodyHtml: string | null;
    unread: boolean;
    trashed: boolean;
    inInbox: boolean;
    participants: { role: string; address: string; name: string | null }[];
    attachments: {
      id: string;
      filename: string;
      mimeType: string;
      sizeBytes: number;
      contentId: string | null;
      state: string;
    }[];
  }[];
}

/** One thread with its messages; 404 unless the user reads its mailbox. */
export async function getThread(
  db: Db,
  ctx: ActorContext,
  input: { threadId: string },
): Promise<ThreadView> {
  authorizeAny(ctx, "mail.connect", "mail.inbox.read");
  const { threadId } = z.object({ threadId: z.uuid() }).parse(input);
  const t = await q.selectThread(db, threadId);
  if (!t) throw new NotFound();
  const m = await readableMailbox(db, ctx, t.mailboxId);
  const messages = await q.selectMessages(db, t.id);
  const ids = messages.map((x) => x.id);
  const [people, files, clients] = await Promise.all([
    q.selectParticipants(db, ids),
    q.selectAttachments(db, ids),
    q.selectThreadClients(db, t.id),
  ]);
  return {
    id: t.id,
    mailbox: {
      id: m.id,
      kind: m.kind as MailboxKind,
      address: m.address,
      displayName: m.displayName,
    },
    subject: t.subject,
    status: t.status,
    assigneeId: t.assigneeId,
    version: t.version,
    clients: clients.map((c) => ({ clientId: c.clientId, match: c.match as "exact" | "domain" })),
    canWork: canWork(ctx, m),
    messages: messages.map((x) => ({
      id: x.id,
      direction: x.direction as "in" | "out",
      sentAt: x.sentAt,
      fromName: x.fromName,
      subject: x.subject,
      bodyText: x.bodyText,
      bodyHtml: x.bodyHtml,
      unread: x.unread,
      trashed: x.trashed,
      inInbox: x.labelIds.includes("INBOX"),
      participants: people
        .filter((p) => p.messageId === x.id)
        .map((p) => ({ role: p.role, address: p.address, name: p.name })),
      attachments: files
        .filter((a) => a.messageId === x.id)
        .map((a) => ({
          id: a.id,
          filename: a.filename,
          mimeType: a.mimeType,
          sizeBytes: a.sizeBytes,
          contentId: a.contentId,
          state: a.state,
        })),
    })),
  };
}

/** Changing a mailbox's mail: its owner, or for a shared inbox a member with `mail.inbox.work`. */
function canWork(ctx: ActorContext, m: mq.MailboxRow): boolean {
  return m.kind === "personal" ? can(ctx, "mail.connect") : can(ctx, "mail.inbox.work");
}

export const THREAD_ACTIONS = ["read", "unread", "archive", "inbox", "trash", "untrash"] as const;
export type ThreadAction = (typeof THREAD_ACTIONS)[number];

type Scope = "live" | "trashed";
const LABELS: Record<ThreadAction, { add: string[]; remove: string[]; scope: Scope }> = {
  read: { add: [], remove: ["UNREAD"], scope: "live" },
  unread: { add: ["UNREAD"], remove: [], scope: "live" },
  archive: { add: [], remove: ["INBOX"], scope: "live" },
  inbox: { add: ["INBOX"], remove: [], scope: "live" },
  trash: { add: ["TRASH"], remove: ["INBOX"], scope: "live" },
  // Only the trashed messages come back, to the inbox (trash took them out of it).
  untrash: { add: ["INBOX"], remove: ["TRASH"], scope: "trashed" },
};

export const changeThreadSchema = z.object({
  threadId: z.uuid(),
  action: z.enum(THREAD_ACTIONS),
});

/** Marks read or unread, archives, moves to the inbox, trashes or restores a thread. */
export async function changeThread(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof changeThreadSchema>,
): Promise<{ changed: number }> {
  authorizeAny(ctx, "mail.connect", "mail.inbox.work");
  const data = changeThreadSchema.parse(input);
  return db.transaction(async (tx) => {
    const t = await q.selectThread(tx, data.threadId);
    if (!t) throw new NotFound();
    const m = await readableMailbox(tx, ctx, t.mailboxId);
    if (!canWork(ctx, m)) throw new Forbidden("mail.inbox.work");
    const { add, remove, scope } = LABELS[data.action];
    const gmailIds = await q.relabelThread(tx, t.id, add, remove, scope);
    if (gmailIds.length === 0) return { changed: 0 };
    await recordAudit(tx, ctx, {
      action: `mail.thread.${data.action}`,
      entityType: "mail_thread",
      entityId: t.id,
      before: null,
      after: { messages: gmailIds.length },
    });
    await emit(tx, ctx, {
      type: THREAD_MODIFIED,
      aggregateType: "mail_thread",
      aggregateId: t.id,
      payload: { mailboxId: m.id, gmailIds, add, remove },
    });
    return { changed: gmailIds.length };
  });
}

const modifyPayload = z.object({
  mailboxId: z.uuid(),
  gmailIds: z.array(z.string().min(1).max(64)).min(1).max(1000),
  add: z.array(z.string().max(64)).max(10),
  remove: z.array(z.string().max(64)).max(10),
});

/**
 * Worker (`mail.modify`): applies a label change in Gmail. A mailbox that is
 * gone or paused, or messages Gmail no longer has, end the job quietly; a
 * transient failure throws so the queue retries.
 */
export async function runModify(
  db: Db,
  ctx: ActorContext,
  deps: Pick<WorkerDeps, "box" | "gateway">,
  payload: unknown,
): Promise<"applied" | "skipped" | "refused"> {
  authorize(ctx, "mail.connect");
  const data = modifyPayload.parse(payload);
  const m = await mq.selectMailbox(db, data.mailboxId);
  if (!m || (m.status !== "active" && m.status !== "paused")) return "skipped";
  const sealed = await mq.selectSecret(db, m.id);
  if (!sealed) return "skipped";
  const client = deps.gateway.forMailbox(deps.box.open(sealed, secretContext(m.id)));
  try {
    await client.modify(data.gmailIds, data.add, data.remove);
    return "applied";
  } catch (error) {
    const code = gatewayErrorCode(error);
    if (code === "not_found") return "skipped";
    if (code === "invalid_grant" || code === "refused") return "refused";
    throw error;
  }
}
