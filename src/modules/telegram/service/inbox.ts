import { recordAudit } from "@/modules/audit";
import { listStaff } from "@/modules/identity";
import { notifyPermissionHolders } from "@/modules/notifications";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit, markProcessed } from "@/platform/outbox";

import { type ChatRow, selectChatByTgId, touchMember, updateChat, upsertChat } from "../db/chats";
import { clearOldPayloads, finishUpdate, insertUpdate, lockChat, lockUpdate } from "../db/inbox";
import {
  endLink,
  insertLink,
  selectLiveLinkByTg,
  selectLiveLinkByUser,
  takeCode,
  touchLink,
  type LinkRow,
} from "../db/links";
import { command, hashCode, startCode, tgDisplayName, utcDay } from "../engine/ids";
import { botLocale, botText } from "../engine/texts";
import {
  type TgMessage,
  type TgUpdate,
  tgUpdateSchema,
  type TgUser,
  webhookEnvelopeSchema,
} from "../schemas";
import { botActor, queueMessage } from "./outbound";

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
  | "accepted";

interface Step {
  tx: DbExecutor;
  now: Date;
  requestId: string;
}

/** Worker handler for `telegram.update.received.v1`. */
export async function processUpdate(
  db: Db,
  deps: { now?: () => Date },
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
      ? await route({ tx, now, requestId: job.eventId }, parsed.data)
      : "invalid";
    await finishUpdate(tx, job.updateId, outcome, now);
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
    if (group.botMember === "left") await updateChat(step.tx, group.id, { botMember: "member" });
    return "bot_joined";
  }
  const message = update.message;
  if (!message?.from || message.from.is_bot) return "ignored";
  await lockChat(step.tx, message.chat.id);
  if (message.chat.type === "private") return privateMessage(step, message, message.from);
  if (message.chat.type === "group" || message.chat.type === "supergroup") {
    return groupMessage(step, message, message.from);
  }
  return "ignored";
}

/** A group the bot is in: new groups wait for an admin, who hears of them on the bell. */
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
  await upsertChat(step.tx, {
    id: newId(step.now),
    tgChatId: message.chat.id,
    kind: "private",
    status: "approved",
  });
  const code = startCode(message.text);
  if (code) return linkAccount(step, message, from, code);
  const link = await selectLiveLinkByTg(step.tx, from.id);
  if (!link) {
    await notLinkedHint(step, message, from);
    return "unlinked_sender";
  }
  await seen(step, link, from);
  return replyToCommand(step, message, from);
}

async function groupMessage(step: Step, message: TgMessage, from: TgUser): Promise<ProcessOutcome> {
  const kind = message.chat.type === "group" ? "group" : "supergroup";
  const group = await registerGroup(step, message.chat.id, kind, message.chat.title);
  if (group.status !== "approved") return "chat_not_approved";
  await touchMember(step.tx, group.id, from.id, step.now);
  const link = await selectLiveLinkByTg(step.tx, from.id);
  if (!link) {
    await notLinkedHint(step, message, from);
    return "unlinked_sender";
  }
  await seen(step, link, from);
  return replyToCommand(step, message, from);
}

async function replyToCommand(
  step: Step,
  message: TgMessage,
  from: TgUser,
): Promise<ProcessOutcome> {
  const cmd = command(message.text);
  if (cmd === "help" || cmd === "start") {
    await queueMessage(step.tx, {
      cause: ["help", message.chat.id, message.message_id],
      tgChatId: message.chat.id,
      replyTo: message.message_id,
      text: botText(botLocale(null, from.language_code))("help"),
    });
    return "help";
  }
  // Field reports (media, voice, text) are handled from M5 phase 4 on.
  return "accepted";
}

/** At most one "link your account" hint a day per person and chat; no media is fetched. */
async function notLinkedHint(step: Step, message: TgMessage, from: TgUser): Promise<void> {
  await queueMessage(step.tx, {
    cause: ["not-linked", message.chat.id, from.id, utcDay(step.now)],
    tgChatId: message.chat.id,
    replyTo: message.message_id,
    text: botText(botLocale(null, from.language_code))("notLinked"),
  });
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
  const t = botText(botLocale(null, from.language_code));
  const reply = async (text: string) =>
    queueMessage(step.tx, {
      cause: ["link", message.chat.id, message.message_id],
      tgChatId: message.chat.id,
      replyTo: message.message_id,
      text,
    });
  const userId = await takeCode(step.tx, hashCode(code), step.now);
  const staff = userId
    ? (
        await listStaff(
          step.tx,
          botActor(step.requestId),
          { permission: "identity.self.manage" },
          {
            now: () => step.now,
          },
        )
      ).find((s) => s.id === userId)
    : undefined;
  if (!userId || !staff) {
    await reply(t("linkInvalid"));
    return "link_invalid";
  }
  const taken = await selectLiveLinkByTg(step.tx, from.id);
  if (taken && taken.userId !== userId) {
    await reply(t("linkTaken"));
    return "link_taken";
  }
  if (!taken) {
    const actor = botActor(step.requestId, userId);
    const previous = await selectLiveLinkByUser(step.tx, userId);
    if (previous) await endLink(step.tx, previous.id, userId, step.now);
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
