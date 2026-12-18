import type { DbExecutor } from "@/platform/db/transaction";
import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { getOpenIdlePeriod, noteIdlePeriod } from "@/modules/servicing";
import { can, systemActor } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { DomainError } from "@/platform/problem";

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
import {
  insertSuggestions,
  lockMessage,
  selectSuggestionsOfMessage,
  selectTranscript,
} from "../db/suggestions";
import {
  ACTION_PERMISSION,
  actionsFor,
  BREAKDOWN_ACTIONS,
  decodeAction,
  encodeAction,
  fitsTarget,
  isLoggedNow,
  MAX_BUTTON_SUGGESTIONS,
  MAX_DETAIL,
  needsDetail,
  proposalFor,
  type QuickAction,
  saysStopped,
  stopReasonOf,
} from "../engine/actions";
import { causeId } from "../engine/ids";
import { cleanText, type SuggestionKind, withoutLiftCodes } from "../engine/structure";
import { QUESTION_MS } from "../engine/target";
import type { InlineKeyboard } from "../ports";
import type { TgMessage, TgUpdate } from "../schemas";
import { queueMessage } from "./outbound";
import { applyLogNow, applyNoteNow, applyStatusNow } from "./status";
import { lockSuggestion } from "../db/review";
import { selectChatById } from "../db/chats";
import { retireItem, showLiftCard } from "./lift-card";
import { type IntakeStep, type Sender, senderOf, type Translate } from "./sender";
import { SUGGESTION_CREATED } from "./structure";
import { askBlocksLaunch } from "./query-actions";
import {
  ACTION_LABEL,
  askForPhoto,
  canReopen,
  closeReasonKeyboard,
  partsKeyboard,
  decodeCloseVisit,
  decodeReopenVisit,
  endVisit,
  refreshCard,
  reopenVisit,
  visitCardFacts,
} from "./visits";
import {
  lockOpenVisit,
  lockVisit,
  selectLatestInVisit,
  selectVisit,
  selectVisitMessages,
  selectVisitSuggestions,
  type CloseReason,
  type CloseState,
  type VisitRow,
} from "../db/visits";
import { selectOutbound } from "../db/outbound";

/**
 * Quick action buttons (M5 phase 7, ADR-063, F6). They hang under the bot's
 * "Saved for …" confirmation and only the report's sender may press them. A
 * press records a suggestion (origin "button") for office review; Lift
 * stopped, Need part, Stage progress and Need materials first ask one more
 * message. Nothing reaches the service log or a project before review.
 */
type Callback = NonNullable<TgUpdate["callback_query"]>;

const LABEL = ACTION_LABEL;
const ASK: Partial<Record<QuickAction, Parameters<Translate>[0]>> = {
  stopped: "askStopped",
  halted: "askHalted",
  part: "askPart",
  progress: "askProgress",
  materials: "askMaterials",
  other_problem: "askOtherProblem",
  working: "askWorking",
};

const ADDED_TEXT = {
  added: "noted",
  applied: "applied",
  duplicate: "alreadyNoted",
  full: "actionLimit",
} as const satisfies Record<string, Parameters<Translate>[0]>;

/** What a 'detail' conversation keeps: the action and when its button was pressed. */
const detailSchema = z.strictObject({
  action: z.enum([
    "stopped",
    "halted",
    "part",
    "progress",
    "materials",
    "other_problem",
    "working",
  ]),
  at: z.iso.datetime(),
  /** ✏️ on the lift card: the item the answer replaces (lift-card.ts). */
  replaces: z.uuid().optional(),
  /** Bot v2's close flow: the visit closes with this state once answered. */
  close: z.enum(["in_service", "out_of_service"]).optional(),
});

/** Bot v2: the reason a lift is not working, asked on closing; it becomes the stop's note. */
const stopReasonSchema = z.strictObject({
  action: z.literal("stop_reason"),
  at: z.iso.datetime(),
  close: z.literal("out_of_service"),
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
  const pressed = decoded ? await lockMessage(tx, decoded.messageId) : undefined;
  if (!decoded) {
    await toast(sender.t("actionStale"));
    return "button_refused";
  }
  // A visit's card is the lift's (Max 2026-12-14): whoever reported in the visit may use
  // its buttons, on their own latest report there.
  const own =
    pressed?.visitId && pressed.chatId === chat.id && pressed.tgUserId !== callback.from.id
      ? await selectLatestInVisit(tx, pressed.visitId, callback.from.id)
      : undefined;
  const root = own ? await lockMessage(tx, own.id) : pressed;
  // The lift card /problems opens in the private chat acts on the presser's own report in
  // the group (Max 2026-12-14); it is posted again after each press.
  const remote = root !== undefined && root.chatId !== chat.id && chat.kind === "private";
  // Only the report's own sender, in its own chat (or their private chat), acts on it.
  if (!root || (root.chatId !== chat.id && !remote) || root.tgUserId !== callback.from.id) {
    await toast(sender.t("notYours"));
    return "button_refused";
  }
  // From the private chat, the report's group must still be one the bot works in.
  if (remote && !(await groupApproved(tx, root.chatId))) {
    await toast(sender.t("notYours"));
    return "button_refused";
  }
  // A closed visit takes no more news; its card has no buttons left. A private lift card
  // acts only on today's visit.
  const visitOf = root.visitId ? await selectVisit(tx, root.visitId) : undefined;
  if (visitOf?.closedAt || (remote && (!visitOf || visitOf.day !== todayInChisinau(step.now)))) {
    await toast(sender.t("visitAlreadyClosed"));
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
  if (decoded.action === "breakdown") {
    // Breakdown opens its follow-up buttons (CRM revision 2 T1): stopped (broken, or no
    // power / other), still working, or a part needed; each then asks for the words.
    await breakdownMenu(step, sender, chat, callback, root, remote);
    return "action";
  }
  if (!needsDetail(decoded.action)) {
    const added = await addSuggestion(step, sender, root, target, decoded.action, null, step.now);
    await toast(sender.t(ADDED_TEXT[added], { action: label }));
    if (root.visitId) await refreshCard(tx, root.visitId);
    if (remote && root.visitId) await liftCardAgain(step, sender, chat, callback, root.visitId);
    return added === "added" || added === "applied" ? "action" : "button_refused";
  }
  if (open && open.expiresAt > step.now && open.step !== "detail") {
    // A "which lift?" question is still open: answering it comes first.
    await toast(sender.t("answerFirst"));
    return "button_refused";
  }
  const cause = ["cb", callback.id] as const;
  // Max 2026-12-14: don't ask what the report already said. The model already sorted the
  // same news out of the report: say so instead of a second suggestion. A stop whose report
  // has words takes them as its reason.
  const known = await knownFromReport(step, root, decoded.action);
  if (known) {
    // A question still open from an earlier press is no longer the next thing answered.
    if (open?.step === "detail") await closeConversation(tx, chat.id, callback.from.id, step.now);
    const added =
      known.kind === "recorded"
        ? ("duplicate" as const)
        : known.kind === "applied"
          ? ("applied" as const)
          : await addSuggestion(step, sender, root, target, decoded.action, known.detail, step.now);
    if (known.kind === "model" && (added === "applied" || added === "added")) {
      await supersede(step, sender, known.model);
    }
    const detail = quoteDetail(known.detail);
    const text =
      added === "full"
        ? sender.t("actionLimit", { action: label })
        : !detail
          ? sender.t(ADDED_TEXT[added], { action: label })
          : sender.t(
              added === "applied"
                ? "appliedWith"
                : added === "added"
                  ? "notedWith"
                  : "alreadyNotedWith",
              {
                action: label,
                detail,
              },
            );
    if (root.visitId) {
      // The card shows it; the press answers with a pop-up only.
      await toast(text.slice(0, 200));
      await refreshCard(tx, root.visitId);
      if (remote) await liftCardAgain(step, sender, chat, callback, root.visitId);
    } else {
      await queueMessage(tx, {
        cause,
        tgChatId: chat.tgChatId,
        text,
        ...(remote ? {} : { replyTo: root.tgMessageId }),
        callbackId: callback.id,
      });
    }
    return added === "full" ? "button_refused" : "action";
  }
  await queueMessage(tx, {
    cause,
    tgChatId: chat.tgChatId,
    text: sender.t(ASK[decoded.action]!),
    // A group report can't be replied to from the private chat.
    ...(remote ? {} : { replyTo: root.tgMessageId }),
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

/** Breakdown's follow-up buttons, in reply to the report (or under the private lift card). */
async function breakdownMenu(
  step: IntakeStep,
  sender: Sender,
  chat: ChatRow,
  callback: Callback,
  root: MessageRow,
  remote: boolean,
): Promise<void> {
  const visitRow = root.visitId ? await selectVisit(step.tx, root.visitId) : undefined;
  const lift = visitRow
    ? (await visitCardFacts(step.tx, visitRow, step.requestId)).facts.lift
    : "—";
  const buttons = BREAKDOWN_ACTIONS.map((action) => ({
    text: sender.t(LABEL[action]),
    data: encodeAction(action, root.id),
  }));
  await queueMessage(step.tx, {
    cause: ["cb", callback.id],
    tgChatId: chat.tgChatId,
    text: sender.t("askBreakdown", { lift }),
    keyboard: [buttons.slice(0, 2), buttons.slice(2)],
    ...(remote ? {} : { replyTo: root.tgMessageId }),
    callbackId: callback.id,
  });
}

async function groupApproved(tx: IntakeStep["tx"], chatId: string): Promise<boolean> {
  return (await selectChatById(tx, chatId))?.status === "approved";
}

/** The private lift card again, at the bottom of the chat; the pressed copy goes away. */
function liftCardAgain(
  step: IntakeStep,
  sender: Sender,
  chat: ChatRow,
  callback: Callback,
  visitId: string,
): Promise<void> {
  return showLiftCard(step, sender, callback.from.id, chat, visitId, {
    cause: ["cb", callback.id, "card"],
    ...(callback.message ? { clearMessageId: callback.message.message_id } : {}),
  });
}

/** 🔴 Broken or 🟠 No power / other: both put the lift Out of Service. */
function isStop(action: QuickAction): action is "stopped" | "halted" {
  return action === "stopped" || action === "halted";
}

/** What a needs-detail action makes, for a model suggestion's kind. */
/** Only kinds that match one button exactly (a model "part" may be either part button). */
const MODEL_KIND: Partial<Record<QuickAction, SuggestionKind>> = {
  stopped: "idle_start",
  halted: "idle_start",
  progress: "progress",
};

/**
 * What the report already says for a press that would ask: the model's own
 * pending suggestion of that kind (already recorded), else, for Lift stopped, the
 * report's words as the reason ("words"). Undefined: ask.
 */
async function knownFromReport(
  step: IntakeStep,
  root: MessageRow,
  action: QuickAction,
): Promise<Known | undefined> {
  const kind = MODEL_KIND[action];
  if (!kind) return undefined;
  // Max 2026-12-14: in a visit, what any of its reports said counts ("перегорел контактор"
  // said a minute before the press is the reason; the bot doesn't ask again).
  const suggestions = root.visitId
    ? await selectVisitSuggestions(step.tx, root.visitId)
    : await selectSuggestionsOfMessage(step.tx, root.id);
  // Already applied to the lift (the technician's stop shows at once, Max 2026-12-14).
  const applied = suggestions.find(
    (s) => s.status === "confirmed" && s.appliedRef !== null && s.kind === kind,
  );
  if (applied) return { kind: "applied", detail: saidIn(applied.proposal) };
  const model =
    suggestions.find(
      (s) => s.origin === "structurer" && s.status === "pending" && s.kind === kind,
    ) ??
    // A visit's note that only described the fault is the stop's reason once it is pressed.
    (isStop(action) && root.visitId
      ? suggestions.findLast(
          (s) => s.origin === "structurer" && s.status === "pending" && s.kind === "other",
        )
      : undefined);
  if (model) {
    // The technician's own press is their word: a stop is applied, the model's guess retired.
    if (isStop(action)) {
      return { kind: "model", detail: saidIn(model.proposal), model };
    }
    return { kind: "recorded", detail: saidIn(model.proposal) };
  }
  if (!isStop(action)) return undefined;
  const detail = root.visitId
    ? await visitWords(step, root.visitId)
    : cleanText(await wordsOf(step, root), MAX_DETAIL);
  // The press says "stopped"; outside a visit the report's own words must say so too.
  if (detail.length < MIN_REASON || (!root.visitId && !saysStopped(detail))) return undefined;
  const noted = suggestions.some((s) => {
    const p = s.proposal as { button?: unknown; reason?: unknown } | null;
    return (
      s.origin === "button" && s.status === "pending" && p?.button === action && p.reason === detail
    );
  });
  return { kind: noted ? "recorded" : "words", detail };
}

/** A report's words: its text and its voice note's transcript (not an answer to "which lift?"). */
async function wordsOf(step: IntakeStep, m: MessageRow): Promise<string> {
  if (m.answersQuestion) return "";
  const transcript = await selectTranscript(step.tx, m.id);
  return [m.text ?? "", transcript?.text ?? ""]
    .map((w) => w.trim())
    .filter(Boolean)
    .join("\n");
}

/** The newest words in a visit that say more than the lift's code, for a stop's reason. */
async function visitWords(step: IntakeStep, visitId: string): Promise<string> {
  const messages = await selectVisitMessages(step.tx, [visitId]);
  for (const m of [...messages].reverse()) {
    // An address typed to answer "which lift?" is no reason (CRM revision 2 T1).
    if (m.answersQuestion) continue;
    const words = cleanText(withoutLiftCodes(await wordsOf(step, m)), MAX_DETAIL);
    if (words.length >= MIN_REASON) return words;
  }
  return "";
}

type Known =
  | { kind: "recorded" | "words" | "applied"; detail: string }
  | { kind: "model"; detail: string; model: { id: string; version: number } };

function saidIn(proposal: unknown): string {
  const p = (proposal ?? {}) as Record<string, unknown>;
  return (
    [p.reason, p.part_name, p.summary].find(
      (v): v is string => typeof v === "string" && v.trim().length > 0,
    ) ?? ""
  );
}

/** Words shorter than this ("ok") are no reason: the bot asks. */
const MIN_REASON = 8;

/** The model's suggestion the technician's own press replaced (one news, one item). */
function supersede(
  step: IntakeStep,
  sender: Sender,
  model: { id: string; version: number; appliedRef?: string | null; elevatorId?: string | null },
): Promise<void> {
  return retireItem(step, sender.actor, model, "button");
}

function quoteDetail(detail: string): string {
  const flat = detail.replace(/\s+/g, " ").trim();
  return flat.length > 80 ? `${flat.slice(0, 79)}…` : flat;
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
  const why = stopReasonSchema.safeParse(conversation.options);
  if (why.success) {
    await answerStopReason(step, chat, conversation, sender, message, text);
    return;
  }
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
  const remote = root.chatId !== chat.id;
  if (
    (root.visitId && (await selectVisit(tx, root.visitId))?.closedAt) ||
    (remote && !(await groupApproved(tx, root.chatId)))
  ) {
    await reply("visitAlreadyClosed");
    return;
  }
  const { action, at, replaces } = parsed.data;
  // ✏️: the item it changes must still wait for the office, and be this sender's, on this report.
  const old = replaces ? await lockSuggestion(tx, replaces) : undefined;
  if (
    replaces &&
    (old?.suggestion.status !== "pending" ||
      old.message.id !== root.id ||
      old.message.tgUserId !== conversation.tgUserId)
  ) {
    await reply("itemDecided");
    return;
  }
  const detail = cleanText(text, 1000);
  const added = await addSuggestion(step, sender, root, target, action, detail, new Date(at));
  if (old && (added === "added" || added === "applied")) {
    await retireItem(step, sender.actor, old.suggestion, "edit");
  }
  if (parsed.data.close && root.visitId) {
    // The part asked on closing: the visit closes with the state given (bot v2).
    // A visit already holding the most items says so, rather than dropping the part silently.
    if (added === "full") await reply(ADDED_TEXT.full, { action: sender.t(LABEL[action]) });
    await closeAnswered(step, sender, chat, conversation, message, root, parsed.data.close);
    return;
  }
  if (root.visitId && added !== "full") {
    // The card shows the answer; the question leaves the chat (Max 2026-12-14).
    const prompt = await selectOutbound(tx, conversation.promptOutboundId);
    if (prompt?.tgMessageId) {
      await queueMessage(tx, {
        cause: ["detail", message.chat.id, message.message_id],
        tgChatId: chat.tgChatId,
        text: "-",
        toast: true,
        clearMessageId: prompt.tgMessageId,
      });
    }
    await refreshCard(tx, root.visitId);
    if (remote) {
      await showLiftCard(step, sender, conversation.tgUserId, chat, root.visitId, {
        cause: ["detail", message.chat.id, message.message_id, "card"],
      });
    }
    return;
  }
  await reply(ADDED_TEXT[added], { action: sender.t(LABEL[action]) });
}

/**
 * The answer to "why is the lift not working?" (bot v2): the words become the
 * reason of the stop the sender recorded on closing; a stop someone else
 * reported, or one the office confirmed, gets them as a note for the office
 * instead. The visit then closes as out of service.
 */
async function answerStopReason(
  step: IntakeStep,
  chat: ChatRow,
  conversation: ConversationRow,
  sender: Sender,
  message: TgMessage,
  text: string,
): Promise<void> {
  const { tx } = step;
  const root = await lockMessage(tx, conversation.rootMessageId);
  const target = root ? targetOf(root) : null;
  const reply = async (key: "actionStale" | "visitAlreadyClosed"): Promise<void> => {
    await queueMessage(tx, {
      cause: ["detail", message.chat.id, message.message_id],
      tgChatId: chat.tgChatId,
      replyTo: message.message_id,
      text: sender.t(key),
    });
  };
  // The answer never vanishes silently: a stale question says so.
  if (!root?.visitId || target?.kind !== "elevator") return reply("actionStale");
  const visit = await selectVisit(tx, root.visitId);
  if (!visit || visit.closedAt) return reply("visitAlreadyClosed");
  const words = cleanText(text, 1000);
  if (!words) return reply("actionStale");
  const reader = systemActor("worker:telegram.close", ["servicing.read"], {
    requestId: step.requestId,
  });
  const open = await getOpenIdlePeriod(tx, reader, { elevatorId: target.elevatorId });
  let noted = false;
  if (open?.status === "reported" && can(sender.actor, "servicing.idle.write")) {
    try {
      await tx.transaction((sp) =>
        noteIdlePeriod(sp, sender.actor, { idlePeriodId: open.id, note: words }),
      );
      noted = true;
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
    }
  }
  if (!noted) {
    await addSuggestion(step, sender, root, target, "other_problem", words, step.now);
  }
  await closeAnswered(step, sender, chat, conversation, message, root, "out_of_service");
}

/** Whether an open 'detail' question is the close flow's last one (bot v2). */
export function isCloseQuestion(conversation: ConversationRow): boolean {
  const options = conversation.options as { close?: unknown } | null;
  return typeof options?.close === "string";
}

/**
 * A voice note answering the close flow's last question (bot v2: "напишите
 * или скажите голосом"): the note joined the visit like any report, and its
 * transcript reaches the office through the usual sorting; the visit closes.
 */
export async function closeFromVoice(
  step: IntakeStep,
  chat: ChatRow,
  conversation: ConversationRow,
  sender: Sender,
  message: TgMessage,
): Promise<void> {
  const close = (conversation.options as { close?: unknown } | null)?.close;
  if (close !== "in_service" && close !== "out_of_service") return;
  await closeConversation(step.tx, chat.id, conversation.tgUserId, step.now);
  const root = await lockMessage(step.tx, conversation.rootMessageId);
  if (!root) return;
  await closeAnswered(step, sender, chat, conversation, message, root, close);
}

/** Ends the visit after the close flow's last answer; the question leaves the chat. */
async function closeAnswered(
  step: IntakeStep,
  sender: Sender,
  chat: ChatRow,
  conversation: ConversationRow,
  message: TgMessage,
  root: MessageRow,
  state: CloseState,
): Promise<void> {
  const { tx } = step;
  const visit = root.visitId ? await lockVisit(tx, root.visitId) : undefined;
  const visitChat = visit ? await selectChatById(tx, visit.chatId) : undefined;
  if (!visit || visit.closedAt || !visitChat) return;
  await endVisit(step, sender.actor, visit, visitChat, sender.link.userId, state);
  const prompt = await selectOutbound(tx, conversation.promptOutboundId);
  await queueMessage(tx, {
    cause: ["detail", message.chat.id, message.message_id],
    tgChatId: chat.tgChatId,
    text: sender.t("visitClosed"),
    toast: true,
    ...(prompt?.tgMessageId ? { clearMessageId: prompt.tgMessageId } : {}),
  });
}

/**
 * Close visit on a lift's card (Max 2026-12-14): anyone who reported in the
 * visit ends it. A visit with no Visit done yet gets one (the office confirms
 * it into the lift's service log); the card shows the visit closed.
 */
export async function closeVisitPress(
  step: IntakeStep,
  chat: ChatRow,
  callback: Callback,
  link: LinkRow,
): Promise<"action" | "button_refused" | "ignored"> {
  const { tx } = step;
  const sender = await senderOf(step, link, callback.from);
  if (!sender) return "ignored";
  const toast = (text: string) =>
    queueMessage(tx, {
      cause: ["cb", callback.id],
      tgChatId: chat.tgChatId,
      text,
      callbackId: callback.id,
      toast: true,
    });
  const decoded = decodeCloseVisit(callback.data);
  const visitId = decoded?.visitId;
  // Same lock order as a report: the sender's conversation, their report, then the visit.
  await lockConversation(tx, chat.id, callback.from.id);
  const seen = visitId ? await selectVisit(tx, visitId) : undefined;
  // From the lift card in the private chat (Max 2026-12-14), the visit is the group's.
  const remote = seen !== undefined && seen.chatId !== chat.id && chat.kind === "private";
  const visitChat = remote ? await selectChatById(tx, seen.chatId) : seen ? chat : undefined;
  const own =
    seen && visitChat?.id === seen.chatId && visitChat.status === "approved"
      ? await selectLatestInVisit(tx, seen.id, callback.from.id)
      : undefined;
  const root = own ? await lockMessage(tx, own.id) : undefined;
  const visit = seen ? await lockVisit(tx, seen.id) : undefined;
  if (!visit || !visitChat || visit.chatId !== visitChat.id) {
    await toast(sender.t("notYours"));
    return "button_refused";
  }
  if (visit.closedAt) {
    await toast(sender.t("visitAlreadyClosed"));
    await refreshCard(tx, visit.id, visitChat);
    return "button_refused";
  }
  if (!root || root.visitId !== visit.id || !can(sender.actor, ACTION_PERMISSION.elevator)) {
    await toast(sender.t("notYours"));
    return "button_refused";
  }
  if (!decoded?.reason) {
    // Bot v2 (ADR-091, Max 2026-12-17): Close visit asks the lift's state first.
    const { facts } = await visitCardFacts(tx, visit, step.requestId);
    await queueMessage(tx, {
      cause: ["cb", callback.id],
      tgChatId: chat.tgChatId,
      text: sender.t("askCloseState", { lift: facts.lift }),
      keyboard: closeReasonKeyboard(sender.t, visit.id),
      ...(remote || !callback.message ? {} : { replyTo: callback.message.message_id }),
      callbackId: callback.id,
    });
    return "action";
  }
  const target = { kind: "elevator" as const, elevatorId: visit.elevatorId };
  const reason = decoded.reason;
  if (reason !== "in_service" && reason !== "out_of_service") {
    // ADR-088's reasons, from a card or reminder sent before bot v2. Done: a visit with no
    // Visit done yet gets one for the office.
    const hasVisit = (await selectVisitSuggestions(tx, visit.id)).some(
      (s) => s.kind === "visit" && s.status !== "rejected",
    );
    if (reason === "done" && !hasVisit) {
      await addSuggestion(step, sender, root, target, "visit", null, step.now);
    }
    await closeNow(step, sender, chat, callback, visit, visitChat, reason, remote);
    return "action";
  }
  const clear = callback.message ? { clearMessageId: callback.message.message_id } : {};
  if (decoded.parts === null) {
    // The state changes at once (Max: "В работе" switches directly, "Не работает" stops it).
    await applyCloseState(step, sender, root, target, reason);
    await queueMessage(tx, {
      cause: ["cb", callback.id],
      tgChatId: chat.tgChatId,
      text: sender.t("askNeedParts"),
      keyboard: partsKeyboard(sender.t, visit.id, reason),
      callbackId: callback.id,
      ...clear,
    });
    await refreshCard(tx, visit.id, visitChat);
    return "action";
  }
  if (!decoded.parts && reason === "in_service") {
    await closeNow(step, sender, chat, callback, visit, visitChat, reason, remote);
    return "action";
  }
  // Parts: a photo and what to buy; not working without parts: why. The answer closes it.
  const cause = ["cb", callback.id] as const;
  await queueMessage(tx, {
    cause,
    tgChatId: chat.tgChatId,
    text: sender.t(decoded.parts ? "askPartPhoto" : "askStopReason"),
    callbackId: callback.id,
    ...clear,
  });
  await saveConversation(tx, {
    chatId: chat.id,
    tgUserId: callback.from.id,
    step: "detail",
    rootMessageId: root.id,
    options: {
      action: decoded.parts ? "part" : "stop_reason",
      at: step.now.toISOString(),
      close: reason,
    },
    promptOutboundId: causeId(...cause),
    expiresAt: new Date(step.now.getTime() + QUESTION_MS),
    at: step.now,
  });
  return "action";
}

/** Closes the visit now and says so; the question the press came from leaves the chat. */
async function closeNow(
  step: IntakeStep,
  sender: Sender,
  chat: ChatRow,
  callback: Callback,
  visit: VisitRow,
  visitChat: ChatRow,
  reason: CloseReason,
  remote: boolean,
): Promise<void> {
  await endVisit(step, sender.actor, visit, visitChat, sender.link.userId, reason);
  await queueMessage(step.tx, {
    cause: ["cb", callback.id],
    tgChatId: chat.tgChatId,
    text: sender.t("visitClosed"),
    callbackId: callback.id,
    toast: true,
    ...(callback.message ? { clearMessageId: callback.message.message_id } : {}),
  });
  if (remote) await liftCardAgain(step, sender, chat, callback, visit.id);
}

/**
 * The state the technician gave on closing, at once (bot v2): Working ends an
 * open stop (as Back in service), Not working records one (as Lift stopped,
 * without a reason yet; it comes with the next answer). Nothing when the lift
 * is already in that state.
 */
async function applyCloseState(
  step: IntakeStep,
  sender: Sender,
  root: MessageRow,
  target: { kind: "elevator"; elevatorId: string },
  state: CloseState,
): Promise<void> {
  const reader = systemActor("worker:telegram.close", ["servicing.read"], {
    requestId: step.requestId,
  });
  const open = await getOpenIdlePeriod(step.tx, reader, { elevatorId: target.elevatorId });
  if (state === "in_service" && open) {
    await addSuggestion(step, sender, root, target, "back", null, step.now);
  }
  if (state === "out_of_service" && !open) {
    await addSuggestion(step, sender, root, target, "stopped", null, step.now, {
      askPhoto: false,
    });
  }
}

/**
 * Reopen visit on a card closed today (Max 2026-12-14): someone who reported
 * in the visit opens it again to fix it; the card gets its buttons back. A
 * visit the day ended stays closed: today's report opens today's card.
 */
export async function reopenVisitPress(
  step: IntakeStep,
  chat: ChatRow,
  callback: Callback,
  link: LinkRow,
): Promise<"action" | "button_refused" | "ignored"> {
  const { tx } = step;
  const sender = await senderOf(step, link, callback.from);
  if (!sender) return "ignored";
  const toast = (text: string) =>
    queueMessage(tx, {
      cause: ["cb", callback.id],
      tgChatId: chat.tgChatId,
      text,
      callbackId: callback.id,
      toast: true,
    });
  const visitId = decodeReopenVisit(callback.data);
  // Same lock order as Close visit: conversation, report, then the visit.
  await lockConversation(tx, chat.id, callback.from.id);
  const seen = visitId ? await selectVisit(tx, visitId) : undefined;
  const own =
    seen && seen.chatId === chat.id
      ? await selectLatestInVisit(tx, seen.id, callback.from.id)
      : undefined;
  if (own) await lockMessage(tx, own.id);
  const visit = seen ? await lockVisit(tx, seen.id) : undefined;
  if (
    !visit ||
    visit.chatId !== chat.id ||
    !own ||
    !can(sender.actor, ACTION_PERMISSION.elevator)
  ) {
    await toast(sender.t("notYours"));
    return "button_refused";
  }
  if (!visit.closedAt) {
    await toast(sender.t("visitAlreadyOpen"));
    await refreshCard(tx, visit.id, chat);
    return "button_refused";
  }
  const other = await lockOpenVisit(tx, chat.id, visit.elevatorId);
  if (!canReopen(visit, step.now) || other) {
    await toast(sender.t("visitCannotReopen"));
    await refreshCard(tx, visit.id, chat);
    return "button_refused";
  }
  if (!(await reopenVisit(step, sender.actor, visit, chat))) {
    await toast(sender.t("visitCannotReopen"));
    return "button_refused";
  }
  await toast(sender.t("visitReopened"));
  return "action";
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
  /** askPhoto false: the caller asks for the photo itself (bot v2's close flow). */
  opts: { askPhoto?: boolean } = {},
): Promise<keyof typeof ADDED_TEXT> {
  const { tx } = step;
  const buttons = (await selectSuggestionsOfMessage(tx, root.id)).filter(
    (s) => s.origin === "button",
  );
  const pendingSame = buttons.some(
    (s) => s.status === "pending" && (s.proposal as { button?: unknown } | null)?.button === action,
  );
  if (!needsDetail(action) && pendingSame) return "duplicate";
  // Planned maintenance, a false call or a rescue is recorded once a visit. The visit's
  // lock (after the report's, as Close visit takes them) keeps two technicians from both
  // recording it; one the office still has to decide may be pressed again.
  if (isLoggedNow(action)) {
    if (root.visitId) await lockVisit(tx, root.visitId);
    const earlier = root.visitId
      ? await selectVisitSuggestions(tx, root.visitId)
      : await selectSuggestionsOfMessage(tx, root.id);
    if (
      earlier.some(
        (s) =>
          s.status === "confirmed" &&
          (s.proposal as { button?: unknown } | null)?.button === action,
      )
    ) {
      return "duplicate";
    }
  }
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
  if (target.kind === "elevator" && opts.askPhoto !== false) {
    await askForPhoto(tx, root, { id, kind, proposal });
  }
  // An installer's missing part: does it block the launch? (CRM revision 2 T3, ADR-090)
  if (target.kind === "project") await askBlocksLaunch(tx, root, [{ kind, targetKind: "project" }]);
  // A technician's stop or return changes the lift's status at once (Max, 2026-12-14).
  if (target.kind === "elevator" && (isStop(action) || action === "back")) {
    const applied = await applyStatusNow(
      step,
      sender.actor,
      root,
      target.elevatorId,
      action,
      { id, version: 1 },
      detail,
      stopReasonOf(proposal),
    );
    if (applied) return "applied";
  }
  // Planned maintenance, a false call or a rescue goes to the lift's history at once:
  // nothing for the office to do (CRM revision 2 T1, Max 2026-12-15).
  if (target.kind === "elevator" && isLoggedNow(action)) {
    const logged = await applyLogNow(
      step,
      sender.actor,
      root,
      target.elevatorId,
      action,
      {
        id,
        version: 1,
      },
      detail ?? (await visitWordsOrNull(step, root)),
    );
    if (logged) return "applied";
  }
  // A maintenance note goes into the lift's history at once; the office may still reject it.
  // "Still working" is a state answer, not a note; a note with no words says nothing.
  const note = kind === "other" && action !== "working" && !!detail?.trim();
  if (target.kind === "elevator" && note && (await inMaintenance(tx, root))) {
    const noted = await applyNoteNow(
      step,
      sender.actor,
      root,
      target.elevatorId,
      { id, version: 1 },
      {
        kind: "note",
        body: detail,
        at: step.now,
      },
    );
    if (noted) await refreshVisitCard(tx, root);
  }
  return "added";
}

/** Whether a report came from a maintenance group (bot v2 notes go to the history at once). */
async function inMaintenance(tx: DbExecutor, root: MessageRow): Promise<boolean> {
  return (await selectChatById(tx, root.chatId))?.context === "maintenance";
}

async function refreshVisitCard(tx: DbExecutor, root: MessageRow): Promise<void> {
  if (root.visitId) await refreshCard(tx, root.visitId);
}

/**
 * A report that says people were freed from the lift (CRM revision 2 T1): a
 * Rescue entry goes into the lift's history at once and the visit closes.
 * Without the right to write the history it stays a suggestion for the office.
 */
export async function recordRescue(
  step: IntakeStep,
  sender: Sender,
  chat: ChatRow,
  messageId: string,
  visitRow: VisitRow,
  text: string,
): Promise<void> {
  const root = await lockMessage(step.tx, messageId);
  if (!root || !can(sender.actor, ACTION_PERMISSION.elevator)) return;
  // Locked like Close visit: a visit someone closed meanwhile is not closed twice.
  const locked = await lockVisit(step.tx, visitRow.id);
  if (!locked || locked.closedAt) return;
  const target = { kind: "elevator" as const, elevatorId: visitRow.elevatorId };
  const words = cleanText(withoutLiftCodes(text), MAX_DETAIL) || null;
  const added = await addSuggestion(step, sender, root, target, "rescue", words, step.now);
  if (added !== "applied") return;
  await endVisit(step, sender.actor, locked, chat, sender.link.userId, "rescue");
}

/** The visit's words, for a log entry's text; null when it said nothing. */
async function visitWordsOrNull(step: IntakeStep, root: MessageRow): Promise<string | null> {
  const words = root.visitId
    ? await visitWords(step, root.visitId)
    : cleanText(withoutLiftCodes(await wordsOf(step, root)), MAX_DETAIL);
  return words || null;
}
