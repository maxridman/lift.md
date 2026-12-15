import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { listStaff } from "@/modules/identity";
import { createQueryTask, listTasksByIds } from "@/modules/tasks";
import { actingUser, type ActorContext, authorize, can } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, NotFound } from "@/platform/problem";

import { type ChatRow, selectChatById } from "../db/chats";
import {
  type LinkRow,
  selectLiveLinkByTg,
  selectLiveLinkByUser,
  selectLiveLinks,
} from "../db/links";
import { targetOf } from "../db/messages";
import {
  answerQuestion,
  archiveSuggestions,
  type CardRef,
  insertQueryTask,
  insertQuestion,
  lockCardMessage,
  lockLaunchQuestionItems,
  lockPendingOfCard,
  lockQuestionByReply,
  lockSuggestionRow,
  selectCardQuestions,
  selectCardTasks,
  selectOpenBlockers,
  setBlocksLaunch,
  solveBlocker,
} from "../db/query-actions";
import { sectionOf, selectSenderNames } from "../db/review";
import { causeId } from "../engine/ids";
import { botText, linkLocale } from "../engine/texts";
import {
  archiveQuerySchema,
  askQuerySchema,
  projectBlockersSchema,
  queryTaskFormSchema,
  solveBlockerSchema,
  type TgMessage,
  type TgUpdate,
} from "../schemas";
import { queueMessage } from "./outbound";
import { authorizeReviewer, liftOf, PERMISSION } from "./review";
import { type IntakeStep, senderOf } from "./sender";

/**
 * Query card actions (CRM revision 2 T3, ADR-090, Max's plan): on every
 * Maintenance or Installation Query card the office can Ask (a question in
 * Telegram to the sender or someone else, answered by replying to it), Make
 * Task (a task linked to the lift or project) and Close and Archive (the
 * card's open items leave the queue without being applied). An installer's
 * problem on a project can block its launch; the project page lists the open
 * ones until they are solved there or their card is closed.
 */
export interface Deps {
  now?: () => Date;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

/** How much of the report a question quotes back to the person asked. */
const QUOTE = 160;
/** Most launch blockers a project page lists. */
const BLOCKERS_SHOWN = 50;

export interface QueryQuestion {
  id: string;
  askedBy: string;
  toUserId: string;
  text: string;
  answer: string | null;
  askedAt: Date;
  answeredAt: Date | null;
}

export interface QueryTaskView {
  id: string;
  title: string;
  status: string;
  assigneeId: string;
}

/** The card a report anchors, locked, with the reviewer's right to its section checked. */
async function lockCard(tx: DbExecutor, ctx: ActorContext, messageId: string) {
  const row = await lockCardMessage(tx, messageId);
  if (!row) throw new NotFound();
  const target = targetOf(row.message) ?? { kind: "none" as const };
  authorize(ctx, PERMISSION[sectionOf(target.kind, row.chat.context)]);
  const card: CardRef = { messageId: row.message.id, visitId: row.message.visitId };
  return { ...row, target, card };
}

/**
 * Ask: one question in the private chat of the report's sender (or the
 * person chosen), quoting the report. Their reply to that message is the
 * answer, shown on the card.
 */
export async function askQuery(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof askQuerySchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorizeReviewer(ctx);
  const data = askQuerySchema.parse(input);
  const by = actingUser(ctx);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    const { message, target, card } = await lockCard(tx, ctx, data.messageId);
    const to = data.toUserId ?? message.userId;
    if (!to) throw new Conflict("query_no_recipient", [{ path: "toUserId", code: "required" }]);
    // Only the report's sender or staff the picker offers (listAskablePeople).
    if (to !== message.userId && !(await isStaff(tx, ctx, to))) {
      throw new Conflict("recipient_not_allowed", [
        { path: "toUserId", code: "recipient_not_allowed" },
      ]);
    }
    const link = await selectLiveLinkByUser(tx, to);
    if (!link) {
      throw new Conflict("recipient_not_linked", [
        { path: "toUserId", code: "recipient_not_linked" },
      ]);
    }
    const id = newId(at);
    const t = botText(linkLocale(link));
    const where =
      target.kind === "elevator" ? await liftOf(tx, ctx.requestId, target.elevatorId) : null;
    const said = (message.text ?? "").trim();
    const cause = ["query-question", id];
    await queueMessage(tx, {
      cause,
      tgChatId: link.tgUserId,
      text: [
        t("queryQuestion", { where: where ? ` (${where})` : "" }),
        said ? t("quoted", { text: clip(said, QUOTE) }) : "",
        data.text,
        t("queryReplyHint"),
      ]
        .filter(Boolean)
        .join("\n"),
    });
    await insertQuestion(tx, {
      id,
      messageId: card.messageId,
      visitId: card.visitId,
      askedBy: by,
      toUserId: to,
      text: data.text,
      outboundId: causeId(...cause),
      createdAt: at,
    });
    await recordAudit(tx, ctx, {
      action: "telegram.query.ask",
      entityType: "telegram_message",
      entityId: card.messageId,
      after: { questionId: id, toUserId: to },
    });
    return { id };
  });
}

async function isStaff(db: DbExecutor, ctx: ActorContext, userId: string): Promise<boolean> {
  if (!can(ctx, "identity.self.manage")) return false;
  const staff = await listStaff(db, ctx, { permission: "identity.self.manage" });
  return staff.some((s) => s.id === userId);
}

/**
 * Who the office can Ask from a card: staff linked to Telegram, by name
 * (the reviewer may lack telegram.users.read, so not the Telegram Users list).
 */
export async function listAskablePeople(
  db: DbExecutor,
  ctx: ActorContext,
): Promise<{ id: string; name: string }[]> {
  authorizeReviewer(ctx);
  const [links, staff] = await Promise.all([
    selectLiveLinks(db),
    can(ctx, "identity.self.manage")
      ? listStaff(db, ctx, { permission: "identity.self.manage" })
      : [],
  ]);
  const linked = new Set(links.map((l) => l.userId));
  return staff.filter((s) => linked.has(s.id)).map(({ id, name }) => ({ id, name }));
}

/** Make Task: a task for the reviewer or someone else, linked to the card and its lift or project. */
export async function makeQueryTask(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof queryTaskFormSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorizeReviewer(ctx);
  authorize(ctx, "tasks.work");
  const data = queryTaskFormSchema.parse(input);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    const { target, card } = await lockCard(tx, ctx, data.messageId);
    const { id } = await createQueryTask(
      tx,
      ctx,
      {
        title: data.title,
        description: data.description,
        assigneeId: data.assigneeId,
        dueOn: data.dueOn ?? null,
        priority: data.priority,
        elevatorId: target.kind === "elevator" ? target.elevatorId : null,
        projectId: target.kind === "project" ? target.projectId : null,
      },
      { now: () => at },
    );
    await insertQueryTask(tx, {
      taskId: id,
      messageId: card.messageId,
      visitId: card.visitId,
      createdAt: at,
    });
    await recordAudit(tx, ctx, {
      action: "telegram.query.task",
      entityType: "telegram_message",
      entityId: card.messageId,
      after: { taskId: id },
    });
    return { id };
  });
}

/**
 * Close and Archive: the card's open items leave the queue without being
 * applied (nothing changes in servicing or projects) and its launch blockers
 * are cleared. The sender is not messaged.
 */
export async function archiveQuery(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof archiveQuerySchema>,
  deps: Deps = {},
): Promise<{ archived: number }> {
  authorizeReviewer(ctx);
  const data = archiveQuerySchema.parse(input);
  const by = actingUser(ctx);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    const { card } = await lockCard(tx, ctx, data.messageId);
    const pending = await lockPendingOfCard(tx, card);
    if (pending.length === 0) throw new Conflict("query_already_closed");
    await archiveSuggestions(
      tx,
      card,
      pending.map((s) => s.id),
      by,
      at,
    );
    await recordAudit(tx, ctx, {
      action: "telegram.query.archive",
      entityType: "telegram_message",
      entityId: card.messageId,
      before: { pending: pending.map((s) => s.id) },
      after: { status: "archived" },
    });
    return { archived: pending.length };
  });
}

/**
 * The questions and tasks of the cards shown, by card key (visit or message
 * id). Called by listQueries after its own permission check.
 */
export async function cardExtras(
  db: DbExecutor,
  ctx: ActorContext,
  cards: readonly CardRef[],
): Promise<Map<string, { questions: QueryQuestion[]; tasks: QueryTaskView[] }>> {
  authorizeReviewer(ctx);
  const visitIds = cards.flatMap((c) => (c.visitId ? [c.visitId] : []));
  const messageIds = cards.flatMap((c) => (c.visitId ? [] : [c.messageId]));
  const [questions, links] = await Promise.all([
    selectCardQuestions(db, visitIds, messageIds),
    selectCardTasks(db, visitIds, messageIds),
  ]);
  // Only the tasks the reviewer may see.
  const tasks =
    links.length > 0 && can(ctx, "tasks.work")
      ? await listTasksByIds(
          db,
          ctx,
          links.map((l) => l.taskId),
        )
      : [];
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const out = new Map<string, { questions: QueryQuestion[]; tasks: QueryTaskView[] }>();
  const slot = (key: string) => {
    const found = out.get(key);
    if (found) return found;
    const made = { questions: [] as QueryQuestion[], tasks: [] as QueryTaskView[] };
    out.set(key, made);
    return made;
  };
  for (const q of questions) {
    slot(q.visitId ?? q.messageId).questions.push({
      id: q.id,
      askedBy: q.askedBy,
      toUserId: q.toUserId,
      text: q.text,
      answer: q.answer,
      askedAt: q.createdAt,
      answeredAt: q.answeredAt,
    });
  }
  for (const l of links) {
    const task = byId.get(l.taskId);
    if (!task) continue;
    slot(l.visitId ?? l.messageId).tasks.push({
      id: task.id,
      title: task.title,
      status: task.status,
      assigneeId: task.assigneeId,
    });
  }
  return out;
}

export interface LaunchBlocker {
  id: string;
  kind: string;
  summary: string | null;
  reportedAt: Date;
  senderName: string | null;
  /** The office already confirmed it (a part ordered); the problem is still open. */
  confirmed: boolean;
}

/** A project's open problems that block its launch (project page). */
export async function listLaunchBlockers(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof projectBlockersSchema>,
): Promise<LaunchBlocker[]> {
  authorize(ctx, PERMISSION.installation);
  const { projectId } = projectBlockersSchema.parse(input);
  const rows = await selectOpenBlockers(db, projectId, BLOCKERS_SHOWN);
  const names = await selectSenderNames(db, [...new Set(rows.map((r) => r.tgUserId))]);
  const nameOf = new Map(names.map((n) => [n.tgUserId, n.name]));
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    summary: summaryOf(r.proposal) ?? (r.text ? clip(r.text, QUOTE) : null),
    reportedAt: r.sentAt,
    senderName: nameOf.get(r.tgUserId) ?? null,
    confirmed: r.status === "confirmed",
  }));
}

/** Solved: a launch blocker leaves the project page (its query, if still open, stays). */
export async function solveLaunchBlocker(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof solveBlockerSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, PERMISSION.installation);
  const { id } = solveBlockerSchema.parse(input);
  const by = actingUser(ctx, PERMISSION.installation);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const row = await lockSuggestionRow(tx, id);
    if (!row || row.targetKind !== "project" || !row.blocksLaunch) throw new NotFound();
    if (row.blockerSolvedAt) throw new Conflict("blocker_already_solved");
    await solveBlocker(tx, id, by, at);
    await recordAudit(tx, ctx, {
      action: "telegram.blocker.solve",
      entityType: "telegram_suggestion",
      entityId: id,
      before: { blockerSolvedAt: null },
      after: { blockerSolvedAt: at.toISOString() },
    });
  });
}

/* ---------- In the bot ---------- */

/** "Does this block the launch?" buttons ("bl:y:<report id>" / "bl:n:<report id>", 41 bytes). */
const LAUNCH_DATA = /^bl:([yn]):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function isLaunchData(data: string | undefined): boolean {
  return (data ?? "").startsWith("bl:");
}

/**
 * After an installation report on a project is sorted into a part or a
 * problem note, the bot asks its sender, under the report, whether it blocks
 * the launch (once per report).
 */
export async function askBlocksLaunch(
  tx: DbExecutor,
  report: { id: string; chatId: string; tgMessageId: number; tgUserId: number },
  items: readonly { kind: string; targetKind: string }[],
): Promise<void> {
  const problem = items.some(
    (i) => i.targetKind === "project" && (i.kind === "part" || i.kind === "other"),
  );
  if (!problem) return;
  const chat = await selectChatById(tx, report.chatId);
  if (!chat || chat.status !== "approved") return;
  const t = botText(linkLocale(await selectLiveLinkByTg(tx, report.tgUserId)));
  await queueMessage(tx, {
    cause: ["blocks-launch", report.id],
    tgChatId: chat.tgChatId,
    replyTo: report.tgMessageId,
    text: t("askBlocksLaunch"),
    keyboard: [
      [
        { text: t("blocksLaunchYes"), data: `bl:y:${report.id}` },
        { text: t("blocksLaunchNo"), data: `bl:n:${report.id}` },
      ],
    ],
  });
}

type Callback = NonNullable<TgUpdate["callback_query"]>;

/** The answer to "does this block the launch?": only the report's own sender may give it. */
export async function answerBlocksLaunch(
  step: IntakeStep,
  chat: ChatRow,
  callback: Callback,
  link: LinkRow,
): Promise<"action" | "button_refused" | "ignored"> {
  const sender = await senderOf(step, link, callback.from);
  if (!sender) return "ignored";
  const match = LAUNCH_DATA.exec(callback.data ?? "");
  const toast = (
    key: "blocksLaunchSaved" | "blocksLaunchNotYours" | "blocksLaunchNothing",
    clear: boolean,
  ) =>
    queueMessage(step.tx, {
      cause: ["cb", callback.id],
      tgChatId: chat.tgChatId,
      text: sender.t(key),
      callbackId: callback.id,
      toast: true,
      ...(clear && callback.message ? { clearMessageId: callback.message.message_id } : {}),
    });
  const report = match ? await lockCardMessage(step.tx, match[2]!) : undefined;
  if (
    !match ||
    !report ||
    report.chat.id !== chat.id ||
    report.message.tgUserId !== callback.from.id
  ) {
    await toast("blocksLaunchNotYours", false);
    return "button_refused";
  }
  const blocks = match[1] === "y";
  const items = await lockLaunchQuestionItems(step.tx, report.message.id);
  if (items.length === 0) {
    // Already solved, archived or rejected: nothing left to mark.
    await toast("blocksLaunchNothing", true);
    return "ignored";
  }
  await setBlocksLaunch(
    step.tx,
    items.map((i) => i.id),
    blocks,
  );
  await recordAudit(step.tx, sender.actor, {
    action: "telegram.blocker.answer",
    entityType: "telegram_message",
    entityId: report.message.id,
    after: { blocksLaunch: blocks, suggestionIds: items.map((i) => i.id) },
  });
  await toast("blocksLaunchSaved", true);
  return "action";
}

/**
 * A private-chat message that replies to an office question is its answer:
 * stored on the question (the card shows it) instead of becoming a report.
 * Only the person asked can answer; a second reply changes nothing.
 */
export async function answerQueryQuestion(
  step: IntakeStep,
  chat: ChatRow,
  message: TgMessage,
  link: LinkRow,
): Promise<"query_answer" | null> {
  const replyTo = message.reply_to_message?.message_id;
  if (chat.kind !== "private" || replyTo === undefined) return null;
  const text = (message.text ?? message.caption ?? "").trim();
  if (!text) return null;
  const question = await lockQuestionByReply(step.tx, chat.tgChatId, replyTo);
  if (!question || question.toUserId !== link.userId) return null;
  const first = !question.answeredAt;
  if (first) {
    await answerQuestion(step.tx, question.id, text.slice(0, 4096), step.now);
    const sender = await senderOf(step, link, message.from ?? {});
    if (sender) {
      await recordAudit(step.tx, sender.actor, {
        action: "telegram.query.answer",
        entityType: "telegram_query_question",
        entityId: question.id,
        after: { answeredBy: link.userId },
      });
    }
  }
  const t = botText(linkLocale(link));
  await queueMessage(step.tx, {
    cause: ["query-answer", chat.tgChatId, message.message_id],
    tgChatId: chat.tgChatId,
    replyTo: message.message_id,
    text: t(first ? "queryAnswered" : "queryAlreadyAnswered"),
  });
  return "query_answer";
}

function clip(text: string, max: number): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

function summaryOf(proposal: unknown): string | null {
  if (!proposal || typeof proposal !== "object") return null;
  const p = proposal as Record<string, unknown>;
  const first = [p.name, p.summary].find(
    (v): v is string => typeof v === "string" && v.trim() !== "",
  );
  return first ? clip(first, QUOTE) : null;
}
