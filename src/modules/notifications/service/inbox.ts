import { z } from "zod";

import { listPermissionHolders } from "@/modules/identity";
import { type ActorContext, authorize, type PermissionCode } from "@/platform/actor";
import { Forbidden } from "@/platform/problem";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";

import { countUnread, insertNotifications, markRead, selectInbox } from "../db/inbox";
import { selectBellOff } from "../db/preferences";
import { TEMPLATE_CATEGORY } from "./categories";

/**
 * In-app notifications (M2 phase 9). Modules notify the holders of a
 * permission inside their own transaction, so a notice exists exactly when
 * the change that caused it was committed. Reading and marking read are the
 * user's own state (like UI preferences, no audit row).
 */

/**
 * Templates the bell knows how to show (`notifications.templates.*` in
 * messages). Each names who receives it and the exact data it may carry, so
 * a caller can't send an arbitrary message or put anything else in `data`.
 */
const TASK_DATA = z.strictObject({
  projectId: z.uuid(),
  taskId: z.uuid(),
  number: z.string().regex(/^PRJ-[0-9]{4,}$/),
  title: z.string().min(1).max(200),
});

const GENERAL_TASK_DATA = z.strictObject({
  taskId: z.uuid(),
  title: z.string().min(1).max(200),
});

/** A meeting on the Tasks calendar (ADR-099): `startsAt` is the occurrence's start. */
const MEETING_DATA = z.strictObject({
  meetingId: z.uuid(),
  title: z.string().min(1).max(200),
  startsAt: z.iso.datetime({ offset: true }),
});

/** News (ADR-100 part B). */
const NEWS_DATA = z.strictObject({
  postId: z.uuid(),
  title: z.string().min(1).max(200),
});

/** Improvement requests (ADR-100 part C). */
const SUGGESTION_DATA = z.strictObject({
  requestId: z.uuid(),
  number: z.number().int().min(1),
  title: z.string().min(1).max(200),
});

/** The assistant's monthly budget in whole dollars (ADR-105). */
const BUDGET_DATA = z.strictObject({
  month: z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/),
  budget: z.number().int().min(0),
});

const REQUEST_DATA = z.strictObject({
  requestId: z.uuid(),
  number: z.string().regex(/^CA-[0-9]{4,}$/),
});

const LINK_DATA = z.strictObject({ recipient: z.string().min(1).max(200) });

const TEMPLATES = {
  "billing.statements.stale": {
    permission: "billing.statement.generate",
    data: z.strictObject({
      month: z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/),
      count: z.number().int().min(1),
    }),
  },
  // Edits of draft acts (ADR-114): sent to the approvers, the decision to whoever sent them.
  "billing.act_edits.sent": {
    permission: "billing.act_edit.approve",
    data: z.strictObject({
      month: z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/),
      count: z.number().int().min(1),
    }),
  },
  "billing.act_edits.decided": {
    permission: "billing.act_edit.write",
    data: z.strictObject({
      month: z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/),
      approved: z.number().int().min(0),
      returned: z.number().int().min(0),
    }),
  },
  // e-Factura refused or lost invoices (M2 phase 10): whoever uploads them acts.
  "billing.efactura.problem": {
    permission: "billing.efactura.upload",
    data: z.strictObject({
      month: z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/),
      count: z.number().int().min(1),
    }),
  },
  // Statements whose paid total drifted from their allocations (M2 phase 11, nightly check).
  "billing.payments.mismatch": {
    permission: "admin.jobs.read",
    data: z.strictObject({ count: z.number().int().min(1) }),
  },
  // A board task given to a person or a department (M4 phase 2): sent to named users.
  "projects.task.assigned": { permission: "projects.read", data: TASK_DATA },
  "projects.task.department": { permission: "projects.read", data: TASK_DATA },
  // Purchase requests (M4 phase 5): new ones to whoever orders, arrivals to the requester.
  "procurement.request.created": { permission: "procurement.manage", data: REQUEST_DATA },
  "procurement.goods.partial": { permission: "procurement.read", data: REQUEST_DATA },
  "procurement.goods.received": { permission: "procurement.read", data: REQUEST_DATA },
  // A sealed off-site dump was downloaded (ADR-096): every Global Admin hears of it.
  "backups.dump.downloaded": {
    permission: "backups.download",
    data: z.strictObject({ date: z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/) }),
  },
  // Public tenders (ADR-095): the day's new suggestions to whoever decides, a near bid
  // deadline and a change on MTender to the participation's lead.
  "tenders.suggestions.new": {
    permission: "tenders.decide",
    data: z.strictObject({ count: z.number().int().min(1) }),
  },
  "tenders.deadline.soon": {
    permission: "tenders.bid",
    data: z.strictObject({
      tenderId: z.uuid(),
      title: z.string().min(1).max(200),
      days: z.number().int().min(0).max(30),
    }),
  },
  "tenders.tender.changed": {
    permission: "tenders.bid",
    data: z.strictObject({ tenderId: z.uuid(), title: z.string().min(1).max(200) }),
  },
  // A general task given to someone, and its giver told it is done (ADR-076).
  "tasks.task.assigned": { permission: "tasks.work", data: GENERAL_TASK_DATA },
  "news.important.published": { permission: "news.read", data: NEWS_DATA },
  "news.post.proposed": { permission: "news.publish", data: NEWS_DATA },
  "news.post.decided": {
    permission: "news.propose",
    data: NEWS_DATA.extend({ outcome: z.enum(["published", "declined"]) }),
  },
  // The assistant's monthly budget (ADR-105): 80 % spent, and spent.
  "assistant.budget.warning": { permission: "assistant.manage", data: BUDGET_DATA },
  "assistant.budget.reached": { permission: "assistant.manage", data: BUDGET_DATA },
  "assistant.search_budget.warning": { permission: "assistant.manage", data: BUDGET_DATA },
  "assistant.search_budget.reached": { permission: "assistant.manage", data: BUDGET_DATA },
  "secretary.budget.warning": { permission: "secretary.manage", data: BUDGET_DATA },
  "secretary.budget.reached": { permission: "secretary.manage", data: BUDGET_DATA },
  "suggestions.request.new": { permission: "suggestions.manage", data: SUGGESTION_DATA },
  "suggestions.request.reply": { permission: "suggestions.manage", data: SUGGESTION_DATA },
  "suggestions.request.comment": { permission: "suggestions.submit", data: SUGGESTION_DATA },
  "suggestions.request.status": {
    permission: "suggestions.submit",
    data: SUGGESTION_DATA.extend({ status: z.string().regex(/^[a-z_]{2,20}$/) }),
  },
  "tasks.task.done": { permission: "tasks.work", data: GENERAL_TASK_DATA },
  // A task moved from you to someone else (bot v2, ADR-093).
  "tasks.task.reassigned": { permission: "tasks.work", data: GENERAL_TASK_DATA },
  // A reminder someone set on an open task (ADR-083), every N hours 08:00 to 20:00.
  "tasks.task.reminder": { permission: "tasks.work", data: GENERAL_TASK_DATA },
  // Meetings on the Tasks calendar (ADR-099): to participants, and answers to the organiser.
  "tasks.meeting.invited": { permission: "tasks.work", data: MEETING_DATA },
  "tasks.meeting.changed": { permission: "tasks.work", data: MEETING_DATA },
  "tasks.meeting.cancelled": { permission: "tasks.work", data: MEETING_DATA },
  "tasks.meeting.reminder": { permission: "tasks.work", data: MEETING_DATA },
  "tasks.meeting.answered": {
    permission: "tasks.work",
    data: MEETING_DATA.extend({
      name: z.string().min(1).max(200),
      answer: z.enum(["going", "not_going", "maybe"]),
    }),
  },
  // A sticker print job failed or was lost (ADR-072): to whoever sent it.
  "printing.job.failed": {
    permission: "register.qr.manage",
    data: z.strictObject({
      jobId: z.uuid(),
      reason: z.enum([
        "paper_out",
        "ribbon_out",
        "head_open",
        "printer_error",
        "offline",
        "no_answer",
        "unknown",
      ]),
      labels: z.number().int().min(0).max(1000),
    }),
  },
  // A vendor specification arrived (M6 phase 2): to the opportunity's owner.
  // Legacy since CRM revision 2 (ADR-079): nothing sends it now; kept so old
  // bell rows still render.
  "sales.spec.received": {
    permission: "sales.read",
    data: z.strictObject({
      opportunityId: z.uuid(),
      number: z.string().regex(/^OP-[0-9]{4,}$/),
    }),
  },
  // An offer waits for a decision (M6 phase 4): to whoever approves offers.
  "sales.offer.submitted": {
    permission: "sales.offer.approve",
    data: z.strictObject({
      opportunityId: z.uuid(),
      number: z.string().regex(/^OF-[0-9]{4,}$/),
    }),
  },
  // An offer was approved or returned: to the opportunity's owner and the submitter.
  "sales.offer.decided": {
    permission: "sales.read",
    data: z.strictObject({
      opportunityId: z.uuid(),
      number: z.string().regex(/^OF-[0-9]{4,}$/),
      decision: z.enum(["approved", "returned"]),
    }),
  },
  // An approved offer got no project because the approver cannot manage projects (M6 phase 6).
  "sales.offer.no_project": {
    permission: "sales.read",
    data: z.strictObject({
      opportunityId: z.uuid(),
      number: z.string().regex(/^OF-[0-9]{4,}$/),
    }),
  },
  // Payment milestones became due (M6 phase 7): to accounting, who see contracts.
  "sales.milestone.due": {
    permission: "sales.contract.read",
    data: z.strictObject({ count: z.number().int().min(1).max(100) }),
  },
  // A document email failed after every retry (M8 phase 3): to whoever sends them.
  "billing.email.failed": {
    permission: "billing.email.send",
    data: z.strictObject({
      reference: z.string().min(1).max(60),
      statementId: z.uuid().optional(),
    }),
  },
  // An email written in Mail was not sent (ADR-065): to its writer. No address or subject:
  // the notice also goes to Telegram.
  "mail.send.failed": {
    permission: "mail.connect",
    data: z.strictObject({ mailboxId: z.uuid(), threadId: z.uuid().optional() }),
  },
  // A conversation of a shared inbox was given to someone, or got new mail while they have it.
  "mail.thread.assigned": {
    permission: "mail.inbox.read",
    data: z.strictObject({ threadId: z.uuid() }),
  },
  "mail.thread.answered": {
    permission: "mail.inbox.read",
    data: z.strictObject({ threadId: z.uuid() }),
  },
  // New mail nobody has taken yet in a shared inbox: one notice a sync, to its members.
  "mail.inbox.received": {
    permission: "mail.inbox.read",
    data: z.strictObject({ mailboxId: z.uuid(), count: z.number().int().min(1).max(10_000) }),
  },
  // The reporting views could not be refreshed after every retry (M7 phase 5).
  "reporting.refresh.failed": {
    permission: "admin.jobs.read",
    data: z.strictObject({ errorCode: z.string().regex(/^[a-z0-9_]{1,40}$/i) }),
  },
  // The malware scan found a file infected (M5, ADR-063); its bytes are already deleted.
  "documents.file.infected": {
    permission: "admin.jobs.read",
    data: z.strictObject({
      ownerModule: z.string().regex(/^[a-z]{2,32}$/),
      signature: z.string().min(1).max(200),
    }),
  },
  // The bot was added to a Telegram group (M5, ADR-063): an admin approves it with a context.
  "telegram.chat.pending": {
    permission: "telegram.chats.manage",
    data: z.strictObject({ title: z.string().min(1).max(255) }),
  },
  // A maintenance visit still open at 20:00 Chisinau was closed by the bot (bot v2, ADR-091).
  "telegram.visit.auto_closed": {
    permission: "servicing.idle.confirm",
    data: z.strictObject({ lift: z.string().min(1).max(255) }),
  },
  // UPS due for the half-yearly full discharge (ADR-118): one a person with all their lifts;
  // a notice about a single lift names it.
  "servicing.ups.due": {
    permission: "servicing.log.write",
    data: z.strictObject({
      count: z.number().int().min(1),
      elevatorId: z.uuid().optional(),
      lift: z.string().min(1).max(255).optional(),
    }),
  },
  // External links (ADR-111), to the link's author: the first download, and a link that closed
  // itself after too many wrong passwords. Only whom the link was for, never a file name.
  "files.link.downloaded": { permission: "files.link.create", data: LINK_DATA },
  "files.link.locked": { permission: "files.link.create", data: LINK_DATA },
  "platform.outbox.gave_up": {
    permission: "admin.jobs.read",
    data: z.strictObject({ eventType: z.string().regex(/^[a-z0-9_.]{3,200}$/) }),
  },
} as const satisfies Record<string, { permission: PermissionCode; data: z.ZodType }>;

export type NotificationTemplate = keyof typeof TEMPLATES;
export const NOTIFICATION_TEMPLATES = Object.keys(TEMPLATES) as NotificationTemplate[];

/** The permission each template needs, to read and to receive it. */
export const NOTIFICATION_PERMISSIONS = Object.fromEntries(
  NOTIFICATION_TEMPLATES.map((tpl) => [tpl, TEMPLATES[tpl].permission]),
) as Record<NotificationTemplate, PermissionCode>;

export interface NotificationItem {
  id: string;
  template: string;
  data: Record<string, string | number>;
  createdAt: string;
  read: boolean;
}

/**
 * Notifies every current holder of the template's permission. The caller
 * must hold that permission itself (checked again by identity).
 */
export async function notifyPermissionHolders<T extends NotificationTemplate>(
  db: DbExecutor,
  ctx: ActorContext,
  input: { template: T; data: z.input<(typeof TEMPLATES)[T]["data"]> },
): Promise<number> {
  const spec = Object.hasOwn(TEMPLATES, input.template) ? TEMPLATES[input.template] : undefined;
  if (!spec) throw new Forbidden();
  authorize(ctx, spec.permission);
  const data = spec.data.parse(input.data) as Record<string, string | number>;
  const users = await listPermissionHolders(db, ctx, { permission: spec.permission });
  return deliverNotices(db, ctx, input.template, data, users);
}

/**
 * Notifies the named users who hold the template's permission (anyone else
 * is skipped, so a notice never points at something its reader can't open).
 * The caller must hold that permission itself.
 */
export async function notifyUsers<T extends NotificationTemplate>(
  db: DbExecutor,
  ctx: ActorContext,
  input: { template: T; userIds: readonly string[]; data: z.input<(typeof TEMPLATES)[T]["data"]> },
): Promise<number> {
  const spec = Object.hasOwn(TEMPLATES, input.template) ? TEMPLATES[input.template] : undefined;
  if (!spec) throw new Forbidden();
  authorize(ctx, spec.permission);
  const data = spec.data.parse(input.data) as Record<string, string | number>;
  const wanted = new Set(z.array(z.uuid()).max(500).parse(input.userIds));
  if (wanted.size === 0) return 0;
  const holders = await listPermissionHolders(db, ctx, { permission: spec.permission });
  const users = holders.filter((id) => wanted.has(id));
  return deliverNotices(db, ctx, input.template, data, users);
}

/**
 * `notifications.notice.created.v1` (ADR-097): one per recipient, so the
 * Telegram bot can tell them too. Payload {userId, template, data,
 * notificationId}: the bell's own ids and display values; `notificationId`
 * is null when the person switched this kind off in the bell.
 */
export const NOTICE_CREATED = "notifications.notice.created.v1";

/**
 * Writes the bell rows (skipping people who switched this kind of notice
 * off in the bell) and one event per recipient. Returns how many people
 * hold the template's right and were told, in the bell, in Telegram or
 * neither by their own choice (callers count reachable people with it).
 */
async function deliverNotices(
  db: DbExecutor,
  ctx: ActorContext,
  template: NotificationTemplate,
  data: Record<string, string | number>,
  users: readonly string[],
): Promise<number> {
  const bellOff = await selectBellOff(db, users, TEMPLATE_CATEGORY[template]);
  const rows = users.map((userId) => ({
    userId,
    notificationId: bellOff.has(userId) ? null : newId(),
  }));
  await insertNotifications(
    db,
    rows.flatMap((r) =>
      r.notificationId ? [{ id: r.notificationId, userId: r.userId, template, data }] : [],
    ),
  );
  // No Telegram copy of a relay alert (ADR-097): if Telegram's own queues are the broken
  // part, a copy would give up too and raise the next alert, without end.
  if (template === "platform.outbox.gave_up") return users.length;
  for (const r of rows) {
    await emit(db, ctx, {
      type: NOTICE_CREATED,
      aggregateType: "notification",
      aggregateId: r.notificationId ?? r.userId,
      payload: { userId: r.userId, template, data, notificationId: r.notificationId },
    });
  }
  return users.length;
}

const SELF = "identity.self.manage" as const;

/** A page cursor: the last row's time and id ("2026-12-19T21:00:00.000Z_<uuid>"). */
const cursorSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z_[0-9a-f-]{36}$/)
  .transform((c) => ({ at: new Date(c.slice(0, c.indexOf("_"))), id: c.slice(c.indexOf("_") + 1) }))
  .refine((c) => !Number.isNaN(c.at.getTime()));

/**
 * The person's own notifications, newest first. The bell asks for unread ones
 * only (Max 2026-12-19); the All Notifications page pages through every one.
 */
export async function listMyNotifications(
  db: Db,
  ctx: ActorContext,
  input: { limit?: number; unreadOnly?: boolean; before?: string } = {},
): Promise<{ items: NotificationItem[]; unread: number; nextCursor: string | null }> {
  authorize(ctx, SELF);
  if (ctx.kind !== "user") return { items: [], unread: 0, nextCursor: null };
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 50);
  // A cursor that does not parse (an edited URL) shows the first page.
  const parsed = input.before === undefined ? undefined : cursorSchema.safeParse(input.before);
  const before = parsed?.success ? parsed : undefined;
  const [rows, unread] = await Promise.all([
    selectInbox(db, ctx.userId, limit + 1, {
      unreadOnly: input.unreadOnly === true,
      ...(before ? { before: before.data } : {}),
    }),
    countUnread(db, ctx.userId),
  ]);
  const more = rows.length > limit;
  const page = more ? rows.slice(0, limit) : rows;
  const last = page.at(-1);
  return {
    nextCursor: more && last ? `${last.createdAt.toISOString()}_${last.id}` : null,
    items: page.map((r) => ({
      id: r.id,
      template: r.template,
      data: (r.data ?? {}) as Record<string, string | number>,
      createdAt: r.createdAt.toISOString(),
      read: r.readAt !== null,
    })),
    unread,
  };
}

export const markNotificationsReadSchema = z.object({
  ids: z.array(z.uuid()).min(1).max(50).optional(),
});

export async function markNotificationsRead(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof markNotificationsReadSchema>,
  deps: { now?: () => Date } = {},
): Promise<{ marked: number }> {
  authorize(ctx, SELF);
  const { ids } = markNotificationsReadSchema.parse(input);
  if (ctx.kind !== "user") return { marked: 0 };
  return { marked: await markRead(db, ctx.userId, (deps.now ?? (() => new Date()))(), ids) };
}
