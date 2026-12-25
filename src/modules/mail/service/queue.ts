/**
 * Working a conversation (M9 phase 5, ADR-065). In a shared inbox each one is
 * open, assigned or done: a member takes it or gives it to another member,
 * and closes it, which archives it in Gmail; new mail brings it back
 * (service/sync.ts). In any mailbox its worker can link a client by hand and
 * turn it into an idle report, a purchase request or a project task. Audit
 * rows carry ids only, never a subject or an address.
 */
import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { listPermissionHolders } from "@/modules/identity";
import { notifyUsers } from "@/modules/notifications";
import { type ActorContext, authorize } from "@/platform/actor";
import { type Db, type DbExecutor, postgresError, type Tx } from "@/platform/db/transaction";
import { Conflict, Forbidden, NotFound } from "@/platform/problem";

import * as mq from "../db/mailboxes";
import * as q from "../db/queue";
import { selectThread, type ThreadRow } from "../db/threads";
import { LINK_ENTITY_TYPES, type LinkEntityType, type ThreadStatus } from "../engine/model";
import { authorizeAny, canWork, readableMailbox, readableMailboxes } from "./access";
import { relabel } from "./threads";

const ENTITY = "mail_thread";

/** The thread, locked, if this user may work its mailbox; 404 when they can't even read it. */
async function lockWorkable(
  tx: Tx,
  ctx: ActorContext,
  threadId: string,
): Promise<{ t: ThreadRow; m: mq.MailboxRow }> {
  const t = await q.lockThread(tx, threadId);
  if (!t) throw new NotFound();
  const m = await readableMailbox(tx, ctx, t.mailboxId);
  if (!canWork(ctx, m)) throw new Forbidden("mail.inbox.work");
  return { t, m };
}

/** As above, for a conversation of a shared inbox at the version the user saw. */
async function lockQueued(tx: Tx, ctx: ActorContext, threadId: string, version: number) {
  const { t, m } = await lockWorkable(tx, ctx, threadId);
  if (m.kind !== "shared") throw new NotFound();
  if (t.version !== version) throw new Conflict("stale_mail_thread");
  return { t, m };
}

async function move(
  tx: Tx,
  ctx: ActorContext,
  t: ThreadRow,
  action: string,
  next: { status: ThreadStatus; assigneeId: string | null },
): Promise<void> {
  await q.setQueueState(tx, t.id, next);
  await recordAudit(tx, ctx, {
    action,
    entityType: ENTITY,
    entityId: t.id,
    before: { status: t.status, assigneeId: t.assigneeId },
    after: next,
  });
}

const versioned = z.object({ threadId: z.uuid(), version: z.number().int().min(1) });

export const assignThreadSchema = versioned.extend({
  /** Null puts it back for everyone. */
  assigneeId: z.uuid().nullable(),
});

/** Gives an open conversation to a member of the inbox (or to nobody) and tells them. */
export async function assignThread(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof assignThreadSchema>,
): Promise<void> {
  authorize(ctx, "mail.inbox.work");
  const data = assignThreadSchema.parse(input);
  await db.transaction(async (tx) => {
    // The membership before the thread, as removeInboxMember does: a member removed
    // meanwhile gives back what they had, and must not be given more.
    const seen = await selectThread(tx, data.threadId);
    if (!seen) throw new NotFound();
    const isMember =
      data.assigneeId === null || (await mq.lockMember(tx, seen.mailboxId, data.assigneeId));
    const { t } = await lockQueued(tx, ctx, data.threadId, data.version);
    if (t.status === "done") throw new Conflict("mail_thread_closed");
    if (t.assigneeId === data.assigneeId) return;
    // Someone who left or may not answer here would keep it from everyone else.
    const mayWork =
      data.assigneeId === null ||
      (await listPermissionHolders(tx, ctx, { permission: "mail.inbox.work" })).includes(
        data.assigneeId,
      );
    if (!isMember || !mayWork) {
      throw new Conflict("not_inbox_member", [{ path: "assigneeId", code: "not_inbox_member" }]);
    }
    await move(tx, ctx, t, "mail.thread.assign", {
      status: data.assigneeId === null ? "open" : "assigned",
      assigneeId: data.assigneeId,
    });
    if (data.assigneeId !== null && !(ctx.kind === "user" && ctx.userId === data.assigneeId)) {
      await notifyUsers(tx, ctx, {
        template: "mail.thread.assigned",
        userIds: [data.assigneeId],
        data: { threadId: t.id },
      });
    }
  });
}

export const closeThreadSchema = versioned.extend({ closed: z.boolean() });

/** Closes a conversation (and archives it in Gmail), or reopens it into the inbox. */
export async function closeThread(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof closeThreadSchema>,
): Promise<void> {
  authorize(ctx, "mail.inbox.work");
  const data = closeThreadSchema.parse(input);
  await db.transaction(async (tx) => {
    const { t, m } = await lockQueued(tx, ctx, data.threadId, data.version);
    if ((t.status === "done") === data.closed) return;
    const reopened = t.assigneeId === null ? "open" : "assigned";
    await move(tx, ctx, t, data.closed ? "mail.thread.close" : "mail.thread.reopen", {
      status: data.closed ? "done" : reopened,
      assigneeId: t.assigneeId,
    });
    await relabel(tx, ctx, { threadId: t.id, mailboxId: m.id }, data.closed ? "archive" : "inbox");
  });
}

export const threadClientSchema = z.object({ threadId: z.uuid(), clientId: z.uuid() });

/** Links a client by hand; confirms a domain guess. */
export async function linkThreadClient(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof threadClientSchema>,
): Promise<void> {
  authorizeAny(ctx, "mail.connect", "mail.inbox.work");
  authorize(ctx, "register.read");
  const data = threadClientSchema.parse(input);
  try {
    await db.transaction(async (tx) => {
      const { t } = await lockWorkable(tx, ctx, data.threadId);
      const before = await q.selectThreadClient(tx, t.id, data.clientId);
      if (before === "exact" || before === "manual") return;
      await q.insertManualClient(tx, t.id, data.clientId);
      await recordAudit(tx, ctx, {
        action: "mail.thread.link_client",
        entityType: ENTITY,
        entityId: t.id,
        before: before ? { clientId: data.clientId, match: before } : null,
        after: { clientId: data.clientId, match: "manual" },
      });
    });
  } catch (error) {
    const pg = postgresError(error);
    if (pg?.code === "23503" && pg.constraint === "thread_client_client_fk") throw new NotFound();
    throw error;
  }
}

/** Removes a guessed or hand-made client link. */
export async function unlinkThreadClient(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof threadClientSchema>,
): Promise<void> {
  authorizeAny(ctx, "mail.connect", "mail.inbox.work");
  authorize(ctx, "register.read");
  const data = threadClientSchema.parse(input);
  await db.transaction(async (tx) => {
    const { t } = await lockWorkable(tx, ctx, data.threadId);
    const before = await q.selectThreadClient(tx, t.id, data.clientId);
    if (!(await q.removeThreadClient(tx, t.id, data.clientId))) return;
    await recordAudit(tx, ctx, {
      action: "mail.thread.unlink_client",
      entityType: ENTITY,
      entityId: t.id,
      before: { clientId: data.clientId, match: before },
      after: null,
    });
  });
}

/**
 * Records that something was made from a conversation. For server code only,
 * in the transaction that created the item: `entityId` is never taken from
 * a browser.
 */
export async function linkCreatedItem(
  db: DbExecutor,
  ctx: ActorContext,
  input: { threadId: string; entityType: LinkEntityType; entityId: string },
): Promise<void> {
  authorizeAny(ctx, "mail.connect", "mail.inbox.work");
  if (ctx.kind !== "user") throw new Forbidden("mail.connect");
  const userId = ctx.userId;
  await db.transaction(async (tx) => {
    const { t } = await lockWorkable(tx, ctx, input.threadId);
    await q.insertThreadLink(tx, { ...input, threadId: t.id, createdBy: userId });
    await recordAudit(tx, ctx, {
      action: "mail.thread.link_item",
      entityType: ENTITY,
      entityId: t.id,
      before: null,
      after: { entityType: input.entityType, entityId: input.entityId },
    });
  });
}

const itemThreadsSchema = z.object({
  entityType: z.enum(LINK_ENTITY_TYPES),
  entityIds: z.array(z.uuid()).max(500),
});

/** The conversations these items came from, only those this user may read. */
export async function listItemThreads(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof itemThreadsSchema>,
): Promise<{ entityId: string; threadId: string; subject: string }[]> {
  authorizeAny(ctx, "mail.connect", "mail.inbox.read");
  const data = itemThreadsSchema.parse(input);
  if (data.entityIds.length === 0) return [];
  const boxes = await readableMailboxes(db, ctx);
  return q.selectItemThreads(db, { ...data, mailboxIds: boxes.map((b) => b.id) });
}

/** What was made from a conversation this user may read, oldest first. */
export async function listThreadLinks(
  db: Db,
  ctx: ActorContext,
  input: { threadId: string },
): Promise<{ entityType: LinkEntityType; entityId: string }[]> {
  authorizeAny(ctx, "mail.connect", "mail.inbox.read");
  const t = await selectThread(db, z.uuid().parse(input.threadId));
  if (!t) throw new NotFound();
  await readableMailbox(db, ctx, t.mailboxId);
  const rows = await q.selectThreadLinks(db, t.id);
  return rows.map((r) => ({ entityType: r.entityType as LinkEntityType, entityId: r.entityId }));
}

/** Ids of the people a conversation of a shared inbox can be given to: members who may work it. */
export async function listThreadAssignees(
  db: Db,
  ctx: ActorContext,
  input: { mailboxId: string },
): Promise<string[]> {
  authorize(ctx, "mail.inbox.work");
  const m = await readableMailbox(db, ctx, z.uuid().parse(input.mailboxId));
  if (m.kind !== "shared") return [];
  const members = (await mq.selectMembers(db, [m.id])).map((r) => r.userId);
  const holders = new Set(await listPermissionHolders(db, ctx, { permission: "mail.inbox.work" }));
  return members.filter((id) => holders.has(id));
}
