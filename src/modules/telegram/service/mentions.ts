import { listStaff } from "@/modules/identity";
import { createTelegramTask, setTaskStatus, titleFrom } from "@/modules/tasks";
import { can } from "@/platform/actor";
import { Conflict, Forbidden, NotFound } from "@/platform/problem";

import type { ChatRow } from "../db/chats";
import { type LinkRow, selectLiveLinksMentioned } from "../db/links";
import { selectMessage, selectMessageIdByTg, targetOf } from "../db/messages";
import { causeId, utcDay } from "../engine/ids";
import { type Mentions, mentionsIn } from "../engine/mentions";
import { mediaOf, textOf } from "../engine/target";
import { botText, linkLocale } from "../engine/texts";
import type { TgMessage, TgUpdate, TgUser } from "../schemas";
import { queueMessage } from "./outbound";
import { type IntakeStep, senderOf } from "./sender";

/**
 * Tasks from @mentions (Max 2026-12-14, ADR-076): in an approved group, a
 * linked sender who mentions a linked colleague gives them a CRM task, one
 * per person per message. The assignee hears of it on the bell and in a
 * private message with a Done button; the group gets one short reply. A
 * mention of someone not linked gets a hint, once a day per chat and name.
 */
const WORK = "tasks.work";
/** One message gives at most this many tasks, and names at most this many unlinked people. */
const MAX_MENTIONS = 10;
const MAX_HINTS = 3;
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** The mentions of a message (text or caption), or null when it names nobody. */
export function messageMentions(message: TgMessage): Mentions | null {
  const text = textOf(message);
  const mentions = mentionsIn(text, message.text ? message.entities : message.caption_entities);
  return mentions.usernames.length > 0 || mentions.userIds.length > 0 ? mentions : null;
}

/** Runs after the message went through intake, so a report it became gives the task its lift. */
export async function mentionTasks(
  step: IntakeStep,
  chat: ChatRow,
  message: TgMessage,
  from: TgUser,
  link: LinkRow,
  mentions: Mentions,
): Promise<number> {
  if (chat.kind === "private") return 0;
  const sender = await senderOf(step, link, from);
  if (!sender || !can(sender.actor, WORK)) return 0;
  const { tx } = step;
  const staff = new Map(
    (await listStaff(tx, sender.actor, { permission: WORK }, { now: () => step.now })).map((s) => [
      s.id,
      s,
    ]),
  );
  const usernames = mentions.usernames.slice(0, MAX_MENTIONS);
  const userIds = mentions.userIds.slice(0, MAX_MENTIONS);
  const links = await selectLiveLinksMentioned(tx, usernames, userIds);
  const byName = new Map<string, LinkRow>();
  for (const l of links) {
    const name = l.tgUsername?.toLowerCase();
    if (name && !byName.has(name)) byName.set(name, l);
  }
  const assignees = new Map<string, LinkRow>();
  const unlinked: string[] = [];
  const take = (l: LinkRow | undefined) => {
    if (l && staff.has(l.userId) && l.userId !== link.userId) assignees.set(l.userId, l);
  };
  for (const name of usernames) {
    const l = byName.get(name);
    // Only a name nobody linked gets the hint; a linked person who can't take tasks is skipped.
    if (!l) unlinked.push(name);
    else take(l);
  }
  for (const id of userIds) take(links.find((l) => l.tgUserId === id));
  const capped = [...assignees].slice(0, MAX_MENTIONS);

  for (const name of unlinked.slice(0, MAX_HINTS)) {
    await queueMessage(tx, {
      cause: ["mention-unlinked", chat.tgChatId, name, utcDay(step.now)],
      tgChatId: chat.tgChatId,
      replyTo: message.message_id,
      text: sender.t("mentionNotLinked", { name: `@${name}` }),
    });
  }
  if (capped.length === 0) return 0;

  // The task points at the stored report when intake kept one (its lift links the task), else
  // at an id derived from the Telegram message, so a repeated update still gives one task.
  const stored = await selectMessageIdByTg(tx, chat.tgChatId, message.message_id);
  const target = stored ? targetOf((await selectMessage(tx, stored))!) : null;
  const messageId = stored ?? causeId("task-message", chat.tgChatId, message.message_id);
  const text = textOf(message).trim();
  const group = chat.title ?? "Telegram";
  const fallback = mediaOf(message)
    ? sender.t("taskFromMedia", { chat: group })
    : sender.t("taskFromChat", { chat: group });
  const title = titleFrom(mentions.rest, fallback);
  const giver = staff.get(link.userId)?.name ?? from.first_name;

  const names: string[] = [];
  for (const [userId, assignee] of capped) {
    const { id, created } = await createTelegramTask(tx, sender.actor, {
      assigneeId: userId,
      title,
      description: text || null,
      messageId,
      ...(target?.kind === "elevator" ? { elevatorId: target.elevatorId } : {}),
      ...(target?.kind === "project" ? { projectId: target.projectId } : {}),
    });
    names.push(staff.get(userId)!.name);
    if (!created) continue;
    const t = botText(linkLocale(assignee));
    await queueMessage(tx, {
      cause: ["task-dm", id],
      tgChatId: assignee.tgUserId,
      text: t("taskAssigned", { from: giver, chat: group, title }),
      keyboard: [[{ text: t("taskDoneButton"), data: encodeTask(id) }]],
    });
  }
  await queueMessage(tx, {
    cause: ["task-made", chat.tgChatId, message.message_id],
    tgChatId: chat.tgChatId,
    replyTo: message.message_id,
    text: sender.t("taskCreated", { names: names.join(", "), count: names.length }),
  });
  return capped.length;
}

/** The Done button's callback data ("tk:<task id>", 39 bytes). */
export function encodeTask(taskId: string): string {
  return `tk:${taskId}`;
}

export function isTaskData(data: string | undefined): boolean {
  return (data ?? "").startsWith("tk:");
}

function decodeTask(data: string | undefined): string | null {
  const match = new RegExp(`^tk:(${UUID})$`).exec(data ?? "");
  return match ? match[1]! : null;
}

type Callback = NonNullable<TgUpdate["callback_query"]>;

/** "✅ Done" under a task's private message: closes it as the person who pressed. */
export async function taskDonePress(
  step: IntakeStep,
  chat: ChatRow,
  callback: Callback,
  link: LinkRow,
): Promise<"task_done" | "button_refused"> {
  const sender = await senderOf(step, link, callback.from);
  const taskId = decodeTask(callback.data);
  const reply = (text: string) =>
    queueMessage(step.tx, {
      cause: ["task-press", callback.id],
      tgChatId: chat.tgChatId,
      callbackId: callback.id,
      text,
    });
  // The task's words are shown only in the person's private chat with the bot.
  if (!sender || !taskId || !can(sender.actor, WORK) || chat.kind !== "private") {
    await reply(botText(linkLocale(link, callback.from.language_code))("taskCantClose"));
    return "button_refused";
  }
  try {
    const { task, changed } = await setTaskStatus(
      step.tx,
      sender.actor,
      { id: taskId, status: "done" },
      { now: () => step.now },
    );
    await reply(
      changed ? sender.t("taskDone", { title: task.title }) : sender.t("taskAlreadyDone"),
    );
    return "task_done";
  } catch (error) {
    if (!(error instanceof NotFound || error instanceof Forbidden || error instanceof Conflict)) {
      throw error;
    }
    await reply(sender.t("taskCantClose"));
    return "button_refused";
  }
}
