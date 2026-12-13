import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { can } from "@/platform/actor";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";

import type { ChatRow } from "../db/chats";
import type { LinkRow } from "../db/links";
import {
  closeConversation,
  type ConversationRow,
  lockConversation,
  type MessageRow,
  saveConversation,
  type Target,
  targetOf,
} from "../db/messages";
import { insertSuggestions, lockMessage, selectSuggestionsOfMessage } from "../db/suggestions";
import {
  ACTION_PERMISSION,
  actionsFor,
  decodeAction,
  encodeAction,
  fitsTarget,
  MAX_BUTTON_SUGGESTIONS,
  needsDetail,
  proposalFor,
  type QuickAction,
} from "../engine/actions";
import { causeId } from "../engine/ids";
import { cleanText } from "../engine/structure";
import { QUESTION_MS } from "../engine/target";
import type { InlineKeyboard } from "../ports";
import type { TgMessage, TgUpdate } from "../schemas";
import { queueMessage } from "./outbound";
import { type IntakeStep, type Sender, senderOf, type Translate } from "./sender";
import { SUGGESTION_CREATED } from "./structure";

/**
 * Quick action buttons (M5 phase 7, ADR-063, F6). They hang under the bot's
 * "Saved for …" confirmation and only the report's sender may press them. A
 * press records a suggestion (origin "button") for office review; Lift
 * stopped, Need part, Stage progress and Need materials first ask one more
 * message. Nothing reaches the service log or a project before review.
 */
type Callback = NonNullable<TgUpdate["callback_query"]>;

const LABEL: Record<QuickAction, Parameters<Translate>[0]> = {
  visit: "actionVisit",
  stopped: "actionStopped",
  back: "actionBack",
  part: "actionPart",
  progress: "actionProgress",
  materials: "actionMaterials",
};
const ASK: Partial<Record<QuickAction, Parameters<Translate>[0]>> = {
  stopped: "askStopped",
  part: "askPart",
  progress: "askProgress",
  materials: "askMaterials",
};

const ADDED_TEXT = {
  added: "noted",
  duplicate: "alreadyNoted",
  full: "actionLimit",
} as const satisfies Record<string, Parameters<Translate>[0]>;

/** What a 'detail' conversation keeps: the action and when its button was pressed. */
const detailSchema = z.strictObject({
  action: z.enum(["stopped", "part", "progress", "materials"]),
  at: z.iso.datetime(),
});

/** The buttons for a report with this target, two a row; none where the sender may not act. */
export function quickActions(
  sender: Sender,
  target: Target,
  messageId: string,
): InlineKeyboard | undefined {
  if (target.kind === "none" || !can(sender.actor, ACTION_PERMISSION[target.kind]))
    return undefined;
  const buttons = actionsFor(target.kind).map((action) => ({
    text: sender.t(LABEL[action]),
    data: encodeAction(action, messageId),
  }));
  const rows: { text: string; data: string }[][] = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  return rows;
}

/** A press on a quick action button. */
export async function answerQuickAction(
  step: IntakeStep,
  chat: ChatRow,
  callback: Callback,
  link: LinkRow,
): Promise<"action" | "button_refused" | "ignored"> {
  const { tx } = step;
  const sender = await senderOf(step, link, callback.from);
  if (!sender) return "ignored";
  const toast = async (text: string) => {
    await queueMessage(tx, {
      cause: ["cb", callback.id],
      tgChatId: chat.tgChatId,
      text,
      callbackId: callback.id,
      toast: true,
    });
  };
  const decoded = decodeAction(callback.data);
  // Same lock order as a report: the sender's conversation, then the message.
  const open = await lockConversation(tx, chat.id, callback.from.id);
  const root = decoded ? await lockMessage(tx, decoded.messageId) : undefined;
  if (!decoded) {
    await toast(sender.t("actionStale"));
    return "button_refused";
  }
  // Only the report's own sender, in its own chat, acts on it.
  if (!root || root.chatId !== chat.id || root.tgUserId !== callback.from.id) {
    await toast(sender.t("notYours"));
    return "button_refused";
  }
  const target = targetOf(root);
  if (!target || target.kind === "none" || !fitsTarget(decoded.action, target.kind)) {
    await toast(sender.t("actionStale"));
    return "button_refused";
  }
  // The sender's permissions now, not when the buttons were sent.
  if (!can(sender.actor, ACTION_PERMISSION[target.kind])) {
    await toast(sender.t("actionNotAllowed"));
    return "button_refused";
  }
  const label = sender.t(LABEL[decoded.action]);
  if (!needsDetail(decoded.action)) {
    const added = await addSuggestion(step, sender, root, target, decoded.action, null, step.now);
    await toast(sender.t(ADDED_TEXT[added], { action: label }));
    return added === "added" ? "action" : "button_refused";
  }
  if (open && open.expiresAt > step.now && open.step !== "detail") {
    // A "which lift?" question is still open: answering it comes first.
    await toast(sender.t("answerFirst"));
    return "button_refused";
  }
  const cause = ["cb", callback.id] as const;
  await queueMessage(tx, {
    cause,
    tgChatId: chat.tgChatId,
    text: sender.t(ASK[decoded.action]!),
    replyTo: root.tgMessageId,
    callbackId: callback.id,
  });
  await saveConversation(tx, {
    chatId: chat.id,
    tgUserId: callback.from.id,
    step: "detail",
    rootMessageId: root.id,
    options: { action: decoded.action, at: step.now.toISOString() },
    promptOutboundId: causeId(...cause),
    expiresAt: new Date(step.now.getTime() + QUESTION_MS),
    at: step.now,
  });
  return "action";
}

/** The message that answers a quick action's question (the reason, the part, what was done). */
export async function answerDetail(
  step: IntakeStep,
  chat: ChatRow,
  conversation: ConversationRow,
  sender: Sender,
  message: TgMessage,
  text: string,
): Promise<void> {
  const { tx } = step;
  await closeConversation(tx, chat.id, conversation.tgUserId, step.now);
  const parsed = detailSchema.safeParse(conversation.options);
  const root = await lockMessage(tx, conversation.rootMessageId);
  const target = root ? targetOf(root) : null;
  const reply = (key: Parameters<Translate>[0], values?: Record<string, string>) =>
    queueMessage(tx, {
      cause: ["detail", message.chat.id, message.message_id],
      tgChatId: chat.tgChatId,
      replyTo: message.message_id,
      text: sender.t(key, values),
    });
  if (
    !parsed.success ||
    !root ||
    !target ||
    target.kind === "none" ||
    !fitsTarget(parsed.data.action, target.kind)
  ) {
    await reply("actionStale");
    return;
  }
  if (!can(sender.actor, ACTION_PERMISSION[target.kind])) {
    await reply("actionNotAllowed");
    return;
  }
  const { action, at } = parsed.data;
  const detail = cleanText(text, 1000);
  const added = await addSuggestion(step, sender, root, target, action, detail, new Date(at));
  await reply(ADDED_TEXT[added], { action: sender.t(LABEL[action]) });
}

/**
 * One button suggestion on a locked report. A second Visit done or Back in
 * service while the first still waits for review is the same news, so it is
 * not added again; a report takes ten button suggestions at most.
 */
export async function addSuggestion(
  step: IntakeStep,
  sender: Sender,
  root: MessageRow,
  target: Exclude<Target, { kind: "none" }>,
  action: QuickAction,
  detail: string | null,
  at: Date,
): Promise<keyof typeof ADDED_TEXT> {
  const { tx } = step;
  const buttons = (await selectSuggestionsOfMessage(tx, root.id)).filter(
    (s) => s.origin === "button",
  );
  const pendingSame = buttons.some(
    (s) => s.status === "pending" && (s.proposal as { button?: unknown } | null)?.button === action,
  );
  if (!needsDetail(action) && pendingSame) return "duplicate";
  // The unique (message, origin, position) index keeps decided rows too: positions only grow.
  const taken = buttons.reduce((max, s) => Math.max(max, s.position + 1), 0);
  if (taken >= MAX_BUTTON_SUGGESTIONS) return "full";
  const { kind, proposal } = proposalFor(action, { detail, at });
  const id = newId(step.now);
  await insertSuggestions(tx, [
    {
      id,
      messageId: root.id,
      position: taken,
      kind,
      origin: "button",
      targetKind: target.kind,
      elevatorId: target.kind === "elevator" ? target.elevatorId : null,
      projectId: target.kind === "project" ? target.projectId : null,
      proposal,
    },
  ]);
  await recordAudit(tx, sender.actor, {
    action: "telegram.suggestion.create",
    entityType: "telegram_message",
    entityId: root.id,
    after: { kinds: [kind], origin: "button", button: action, suggestionIds: [id] },
  });
  await emit(tx, sender.actor, {
    type: SUGGESTION_CREATED,
    aggregateType: "telegram_message",
    aggregateId: root.id,
    payload: { messageId: root.id, suggestionIds: [id] },
  });
  return "added";
}
