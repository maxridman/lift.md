import type { ServicingDeps } from "@/modules/servicing";
import { recordAudit } from "@/modules/audit";
import { listStaff } from "@/modules/identity";
import { notifyPermissionHolders } from "@/modules/notifications";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit, markProcessed } from "@/platform/outbox";

import {
  type ChatRow,
  countPendingGroups,
  selectChatByTgId,
  touchMember,
  updateChat,
  upsertChat,
} from "../db/chats";
import { clearOldPayloads, finishUpdate, insertUpdate, lockChat, lockUpdate } from "../db/inbox";
import { lockConversation } from "../db/messages";
import {
  endLink,
  insertLink,
  selectLiveLinkByTg,
  selectLiveLinkByUser,
  takeCode,
  touchLink,
  type LinkRow,
} from "../db/links";
import { isActionData } from "../engine/actions";
import { isHelpQuestion } from "../engine/help";
import { command, hashCode, startCode, tgDisplayName, utcDay } from "../engine/ids";
import { linkLocale, botText } from "../engine/texts";
import {
  type TgMessage,
  type TgUpdate,
  tgUpdateSchema,
  type TgUser,
  webhookEnvelopeSchema,
} from "../schemas";
import { answerQuickAction, closeVisitPress, reopenVisitPress } from "./actions";
import { isCloseVisitData, isReopenVisitData } from "./visits";
import { answerListCommand, answerProblemPress, isProblemData } from "./commands";
import { answerItemPress, isItemData } from "./lift-card";
import { answerButton, intakeReport, type IntakeOutcome } from "./intake";
import { botActor, queueMessage } from "./outbound";
import { askLanguage, chooseLanguage, isLanguageData } from "./language";
import { answerReminder, isReminderData } from "./reminders";
import { isMeetingData, meetingPress } from "./meeting-press";
import { isTaskData, mentionTasks, messageMentions, taskPress } from "./mentions";
import { answerBlocksLaunch, answerQueryQuestion, isLaunchData } from "./query-actions";

/**
 * The webhook inbox (ADR-063). The web process only stores each update once
 * (by update_id) and emits an event, in one transaction, and answers 200; the
 * worker's `telegram.process-update` does the rest, one chat at a time.
 */
export const UPDATE_RECEIVED = "telegram.update.received.v1";
export const PROCESS_SUBSCRIBER = "telegram.process-update";

/**
 * Stores a webhook update. Called after the secret header was checked (the
 * only credential Telegram sends), so it takes no ActorContext. Answers
 * false for a duplicate or a body that is not an update.
 */
export async function receiveUpdate(db: Db, body: unknown): Promise<boolean> {
  const envelope = webhookEnvelopeSchema.safeParse(body);
  if (!envelope.success) return false;
  const updateId = envelope.data.update_id;
  return db.transaction(async (tx) => {
    if (!(await insertUpdate(tx, updateId, envelope.data))) return false;
    await emit(tx, null, {
      type: UPDATE_RECEIVED,
      aggregateType: "telegram_update",
      aggregateId: String(updateId),
      payload: { updateId },
    });
    return true;
  });
}

export type ProcessOutcome =
  | "duplicate"
  | "gone"
  | "invalid"
  | "ignored"
  | "bot_joined"
  | "bot_left"
  | "chat_not_approved"
  | "unlinked_sender"
  | "linked"
  | "link_invalid"
  | "link_taken"
  | "help"
  | "mylifts"
  | "mytasks"
  | "myday"
  | "problems"
  | "language"
  | "group_migrated"
  | "task_done"
  | "task_started"
  | "task_reassign"
  | "task_reassigned"
  | "meeting_answered"
  | "query_answer"
  | IntakeOutcome;

/** Outcomes whose payload is kept (30 days) for the later phases and debugging; the rest is dropped at once. */
const KEEP_PAYLOAD: ReadonlySet<ProcessOutcome> = new Set(["accepted", "searched", "invalid"]);

/** At most this many groups wait for approval; beyond it new groups are kept silently (no bell, no hello). */
const MAX_PENDING_GROUPS = 20;

interface Step {
  tx: DbExecutor;
  now: Date;
  requestId: string;
  understands?: boolean;
  hears?: boolean;
  servicing?: ServicingDeps;
}

/** Worker handler for `telegram.update.received.v1`. */
export async function processUpdate(
  db: Db,
  /** `understands`: a model is set, so report words are read before the bot answers. */
  deps: {
    now?: () => Date;
    understands?: boolean;
    hears?: boolean;
    /** Servicing's closed-month lock: a technician's stop applies at once. */
    servicing?: ServicingDeps;
  },
  job: { updateId: number; eventId: string },
): Promise<{ outcome: ProcessOutcome }> {
  const now = (deps.now ?? (() => new Date()))();
  return db.transaction(async (tx) => {
    if (!(await markProcessed(tx, PROCESS_SUBSCRIBER, job.eventId))) {
      return { outcome: "duplicate" };
    }
    const row = await lockUpdate(tx, job.updateId);
    if (!row || row.processedAt || row.payload === null) return { outcome: "gone" };
    const parsed = tgUpdateSchema.safeParse(row.payload);
    const outcome = parsed.success
      ? await route(
          {
            tx,
            now,
            requestId: job.eventId,
            understands: deps.understands === true,
            hears: deps.hears === true,
            ...(deps.servicing ? { servicing: deps.servicing } : {}),
          },
          parsed.data,
        )
      : "invalid";
    await finishUpdate(tx, job.updateId, outcome, now, KEEP_PAYLOAD.has(outcome));
    return { outcome };
  });
}

async function route(step: Step, update: TgUpdate): Promise<ProcessOutcome> {
  if (update.my_chat_member) {
    const { chat, new_chat_member } = update.my_chat_member;
    if (chat.type !== "group" && chat.type !== "supergroup") return "ignored";
    await lockChat(step.tx, chat.id);
    if (new_chat_member.status === "left" || new_chat_member.status === "kicked") {
      const known = await selectChatByTgId(step.tx, chat.id);
      if (known) await updateChat(step.tx, known.id, { botMember: "left" });
      return "bot_left";
    }
    const group = await registerGroup(step, chat.id, chat.type, chat.title);
    // An admin that may delete messages can clean a closed visit's chat (bot v2, ADR-091).
    const member =
      new_chat_member.status === "administrator" && new_chat_member.can_delete_messages === true
        ? "admin"
        : "member";
    if (group.botMember !== member) {
      await updateChat(step.tx, group.id, { botMember: member });
      // Whether the bot may delete messages gates the visit cleanup: kept in the audit.
      await recordAudit(step.tx, botActor(step.requestId), {
        action: "telegram.chat.bot_member",
        entityType: "telegram_chat",
        entityId: group.id,
        before: { botMember: group.botMember },
        after: { botMember: member },
      });
    }
    return "bot_joined";
  }
  if (update.callback_query) return pressedButton(step, update.callback_query);
  const message = update.message;
  if (message?.migrate_to_chat_id !== undefined) {
    return migrateGroup(step, message.chat.id, message.migrate_to_chat_id);
  }
  if (message?.migrate_from_chat_id !== undefined) {
    return migrateGroup(step, message.migrate_from_chat_id, message.chat.id);
  }
  if (!message?.from || message.from.is_bot) return "ignored";
  await lockChat(step.tx, message.chat.id);
  if (message.chat.type === "private") return privateMessage(step, message, message.from);
  if (message.chat.type === "group" || message.chat.type === "supergroup") {
    return groupMessage(step, message, message.from);
  }
  return "ignored";
}

/**
 * A group upgraded to a supergroup gets a new chat id: the decision moves
 * with it (Telegram sends both a "moved to" and a "moved from" message;
 * whichever comes first moves the row, the other finds nothing to do).
 */
async function migrateGroup(step: Step, fromId: number, toId: number): Promise<ProcessOutcome> {
  for (const id of [fromId, toId].sort((a, b) => a - b)) await lockChat(step.tx, id);
  const old = await selectChatByTgId(step.tx, fromId);
  if (!old || old.kind === "private") return "group_migrated";
  const target = await selectChatByTgId(step.tx, toId);
  if (!target) {
    await updateChat(step.tx, old.id, { tgChatId: toId, kind: "supergroup" });
  } else if (old.status === "approved" && target.status !== "approved") {
    // The new id wrote first and registered as pending: it takes the old decision.
    await updateChat(step.tx, target.id, {
      status: "approved",
      context: old.context,
      decidedBy: old.decidedBy,
      decidedAt: old.decidedAt,
    });
    await updateChat(step.tx, old.id, { status: "blocked", botMember: "left" });
  } else {
    return "group_migrated";
  }
  await recordAudit(step.tx, botActor(step.requestId), {
    action: "telegram.chat.migrate",
    entityType: "telegram_chat",
    entityId: old.id,
    before: { tgChatId: fromId },
    after: { tgChatId: toId },
  });
  return "group_migrated";
}

/**
 * A group the bot is in: new groups wait for an admin, who hears of them on
 * the bell (unless too many already wait: a stranger can add the bot to any
 * number of groups).
 */
async function registerGroup(
  step: Step,
  tgChatId: number,
  kind: "group" | "supergroup",
  title: string | undefined,
): Promise<ChatRow> {
  const { row, created } = await upsertChat(step.tx, {
    id: newId(step.now),
    tgChatId,
    kind,
    title: title ?? null,
    status: "pending",
  });
  if (created) {
    await recordAudit(step.tx, botActor(step.requestId), {
      action: "telegram.chat.register",
      entityType: "telegram_chat",
      entityId: row.id,
      after: { tgChatId, kind, title: title ?? null },
    });
    if ((await countPendingGroups(step.tx)) > MAX_PENDING_GROUPS) return row;
    await notifyPermissionHolders(step.tx, botActor(step.requestId), {
      template: "telegram.chat.pending",
      data: { title: (title ?? String(tgChatId)).slice(0, 255) || String(tgChatId) },
    });
    await queueMessage(step.tx, {
      cause: ["group.pending", tgChatId],
      tgChatId,
      text: botText("ro")("groupPending"),
    });
  } else if (title && row.title !== title) {
    await updateChat(step.tx, row.id, { title });
  }
  return row;
}

async function privateMessage(
  step: Step,
  message: TgMessage,
  from: TgUser,
): Promise<ProcessOutcome> {
  const { row: chat } = await upsertChat(step.tx, {
    id: newId(step.now),
    tgChatId: message.chat.id,
    kind: "private",
    status: "approved",
  });
  const code = startCode(message.text);
  if (code) return linkAccount(step, message, from, code);
  const link = await activeLink(step, from.id);
  if (!link) {
    await notLinkedHint(step, message, from);
    return "unlinked_sender";
  }
  await seen(step, link, from);
  // A reply to an office question (Ask on a query card, ADR-090) is its answer, not a report.
  const answered = await answerQueryQuestion(step, chat, message, link);
  if (answered) return answered;
  return replyToCommand(step, chat, message, from, link);
}

async function groupMessage(step: Step, message: TgMessage, from: TgUser): Promise<ProcessOutcome> {
  const kind = message.chat.type === "group" ? "group" : "supergroup";
  const group = await registerGroup(step, message.chat.id, kind, message.chat.title);
  if (group.botMember === "left") await updateChat(step.tx, group.id, { botMember: "member" });
  if (group.status !== "approved") return "chat_not_approved";
  await touchMember(step.tx, group.id, from.id, step.now);
  const link = await activeLink(step, from.id);
  if (!link) {
    await notLinkedHint(step, message, from);
    return "unlinked_sender";
  }
  await seen(step, link, from);
  return replyToCommand(step, group, message, from, link);
}

/**
 * A button under one of the bot's questions. Only a linked sender in a chat
 * the bot works in gets an answer; anyone else's press is left to time out.
 */
async function pressedButton(
  step: Step,
  callback: NonNullable<TgUpdate["callback_query"]>,
): Promise<ProcessOutcome> {
  const tgChat = callback.message?.chat;
  if (!tgChat || callback.from.is_bot) return "ignored";
  await lockChat(step.tx, tgChat.id);
  const chat = await selectChatByTgId(step.tx, tgChat.id);
  if (!chat || chat.status !== "approved") return "chat_not_approved";
  const link = await activeLink(step, callback.from.id);
  if (!link) return "unlinked_sender";
  if (isActionData(callback.data)) return answerQuickAction(step, chat, callback, link);
  if (isCloseVisitData(callback.data)) return closeVisitPress(step, chat, callback, link);
  if (isReopenVisitData(callback.data)) return reopenVisitPress(step, chat, callback, link);
  if (isProblemData(callback.data)) return answerProblemPress(step, chat, callback, link);
  if (isItemData(callback.data)) return answerItemPress(step, chat, callback, link);
  if (isReminderData(callback.data)) return answerReminder(step, chat, callback, link);
  if (isLanguageData(callback.data)) return chooseLanguage(step, chat, callback, link);
  if (isTaskData(callback.data)) return taskPress(step, chat, callback, link);
  if (isMeetingData(callback.data)) return meetingPress(step, chat, callback, link);
  if (isLaunchData(callback.data)) return answerBlocksLaunch(step, chat, callback, link);
  return answerButton(step, chat, callback, link);
}

async function replyToCommand(
  step: Step,
  chat: ChatRow,
  message: TgMessage,
  from: TgUser,
  link: LinkRow,
): Promise<ProcessOutcome> {
  const cmd = command(message.text);
  if (cmd === "help" || cmd === "start") {
    await queueMessage(step.tx, {
      cause: ["help", message.chat.id, message.message_id],
      tgChatId: message.chat.id,
      replyTo: message.message_id,
      text: botText(linkLocale(link, from.language_code))("help"),
    });
    return "help";
  }
  if (cmd === "mylifts" || cmd === "mytasks" || cmd === "myday" || cmd === "problems") {
    return answerListCommand(step, message, from, link, cmd);
  }
  if (cmd === "language" || cmd === "limba" || cmd === "lang") {
    return askLanguage(step, message, link, from);
  }
  if (cmd) return "ignored";
  if (chat.kind === "private" && (await asksForHelp(step, chat, message, from))) {
    // Max 2026-12-14: "Как ее исправить ?" got no answer. A short how-to question in the
    // private chat (not the answer to an open question) gets the how-to, not a report.
    await queueMessage(step.tx, {
      cause: ["help", message.chat.id, message.message_id],
      tgChatId: message.chat.id,
      replyTo: message.message_id,
      text: botText(linkLocale(link, from.language_code))("helpFix"),
    });
    return "help";
  }
  // A message that @mentions colleagues in a group gives them tasks; it is still kept as a
  // report (its lift, if named, goes on the task), but the bot asks no "which lift?" about it.
  const mentions = chat.kind === "private" ? null : messageMentions(message);
  const outcome = await intakeReport(step, chat, message, from, link, { quiet: mentions !== null });
  if (mentions) await mentionTasks(step, chat, message, from, link, mentions);
  return outcome;
}

async function asksForHelp(
  step: Step,
  chat: ChatRow,
  message: TgMessage,
  from: TgUser,
): Promise<boolean> {
  if (!isHelpQuestion(message.text)) return false;
  const open = await lockConversation(step.tx, chat.id, from.id);
  return !open || open.expiresAt <= step.now;
}

/** At most one "link your account" hint a day per person and chat; no media is fetched. */
async function notLinkedHint(step: Step, message: TgMessage, from: TgUser): Promise<void> {
  await queueMessage(step.tx, {
    cause: ["not-linked", message.chat.id, from.id, utcDay(step.now)],
    tgChatId: message.chat.id,
    replyTo: message.message_id,
    text: botText(linkLocale(null, from.language_code))("notLinked"),
  });
}

/** Active staff by id (the bot's view; a deactivated user's link counts as none). */
async function activeStaff(step: Step) {
  const staff = await listStaff(
    step.tx,
    botActor(step.requestId),
    { permission: "identity.self.manage" },
    { now: () => step.now },
  );
  return new Map(staff.map((s) => [s.id, s]));
}

/** The sender's live link, only while its user is active staff. */
async function activeLink(step: Step, tgUserId: number): Promise<LinkRow | undefined> {
  const link = await selectLiveLinkByTg(step.tx, tgUserId);
  if (!link) return undefined;
  return (await activeStaff(step)).has(link.userId) ? link : undefined;
}

async function seen(step: Step, link: LinkRow, from: TgUser): Promise<void> {
  await touchLink(step.tx, link.id, {
    at: step.now,
    tgUsername: from.username ?? null,
    tgName: tgDisplayName(from),
    languageCode: from.language_code ?? null,
  });
}

/** `/start <code>` in the private chat: links the sender to the code's CRM user. */
async function linkAccount(
  step: Step,
  message: TgMessage,
  from: TgUser,
  code: string,
): Promise<ProcessOutcome> {
  const taken = await selectLiveLinkByTg(step.tx, from.id);
  const t = botText(linkLocale(taken ?? null, from.language_code));
  const reply = async (text: string) =>
    queueMessage(step.tx, {
      cause: ["link", message.chat.id, message.message_id],
      tgChatId: message.chat.id,
      replyTo: message.message_id,
      text,
    });
  const userId = await takeCode(step.tx, hashCode(code), step.now);
  const staff = userId ? (await activeStaff(step)).get(userId) : undefined;
  if (!userId || !staff) {
    // An account already linked (Max 2026-12-19: a repeated /start said "expired")
    // hears that it is linked, and to whom, instead of a wrong-code message.
    const own = taken ? (await activeStaff(step)).get(taken.userId) : undefined;
    await reply(own ? t("linkAlready", { name: own.name }) : t("linkInvalid"));
    return "link_invalid";
  }
  if (taken && taken.userId !== userId) {
    await reply(t("linkTaken"));
    return "link_taken";
  }
  if (!taken) {
    const actor = botActor(step.requestId, userId);
    const previous = await selectLiveLinkByUser(step.tx, userId);
    if (previous) {
      // The old account hears of it, so a leaked code can't move an account silently.
      await endLink(step.tx, previous.id, userId, step.now);
      await queueMessage(step.tx, {
        cause: ["unlinked", previous.id],
        tgChatId: previous.tgUserId,
        text: botText(linkLocale(previous))("unlinked"),
      });
    }
    const id = newId(step.now);
    await insertLink(step.tx, {
      id,
      userId,
      tgUserId: from.id,
      tgUsername: from.username ?? null,
      tgName: tgDisplayName(from),
      languageCode: from.language_code ?? null,
      linkedAt: step.now,
      lastSeenAt: step.now,
    });
    await recordAudit(step.tx, actor, {
      action: "telegram.link.create",
      entityType: "telegram_user_link",
      entityId: id,
      before: previous ? { tgUserId: previous.tgUserId } : null,
      after: { userId, tgUserId: from.id, tgUsername: from.username ?? null },
    });
  }
  await reply(t("linked", { name: staff.name }));
  return "linked";
}

const PAYLOAD_DAYS = 30;

/** Clears update payloads 30 days after processing (the worker's sweep; the row stays). */
export async function sweepTelegramInbox(db: Db, now: Date = new Date()): Promise<number> {
  return clearOldPayloads(db, new Date(now.getTime() - PAYLOAD_DAYS * 86_400_000));
}
