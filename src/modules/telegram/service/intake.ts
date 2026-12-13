import { recordAudit } from "@/modules/audit";
import { listProjects } from "@/modules/projects";
import { findElevatorByCode, matchElevators, resolveQrToken } from "@/modules/register";
import { listMyElevatorIds } from "@/modules/servicing";
import { type ActorContext, can } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { NotFound } from "@/platform/problem";

import { type ChatRow, selectChatById } from "../db/chats";
import { type LinkRow, selectLiveLinkByTg } from "../db/links";
import {
  closeConversation,
  countMessagesSince,
  insertMedia,
  insertMessage,
  lockConversation,
  type ConversationRow,
  saveConversation,
  selectLastMessage,
  selectMessage,
  setBurstTarget,
  type Target,
  targetOf,
  type TargetVia,
} from "../db/messages";
import { selectOutbound } from "../db/outbound";
import { causeId } from "../engine/ids";
import {
  burstRoot,
  buttonLabel,
  decodeChoice,
  encodeChoice,
  kindOf,
  MAX_ASKS_PER_10_MIN,
  MAX_TYPED_ANSWER,
  MIN_REPORT_TEXT,
  mediaOf,
  qrTokenIn,
  QUESTION_MS,
  textOf,
  worthAsking,
} from "../engine/target";
import {
  type PickerOptions,
  pickerOptionsSchema,
  type TgMessage,
  type TgUpdate,
  type TgUser,
} from "../schemas";
import type { InlineKeyboard } from "../ports";
import { MEDIA_RECEIVED } from "./media";
import { queueMessage } from "./outbound";
import { answerDetail, quickActions } from "./actions";
import { type IntakeStep, type Sender, senderOf, type Translate } from "./sender";
import { MESSAGE_READY } from "./structure";

/**
 * Field reports and the "which lift?" dialog (M5 phase 4, ADR-063, F2 to
 * F5, F7). A linked sender's message is kept with its target when it names
 * one (a lift code, a sticker link), inherits the target of its burst, or
 * the bot asks with the closest register matches as buttons. Everything the
 * bot decides here goes to office review later (phase 8); nothing is written
 * to the service log or a project yet.
 */
export type { IntakeStep } from "./sender";

export type IntakeOutcome =
  | "accepted"
  | "chatter"
  | "searched"
  | "detailed"
  | "ignored"
  | "button"
  | "button_refused"
  | "button_expired"
  | "action";

type Callback = NonNullable<TgUpdate["callback_query"]>;

const SPOKEN = new Set<string>(["voice", "audio"]);
/** Typed answers to "which lift?" are this long; shorter is chat, longer a new report. */
const MIN_ANSWER = 4;
const MAX_ANSWER = 120;

/** A message from a linked sender in a private chat or an approved group. */
export async function intakeReport(
  step: IntakeStep,
  chat: ChatRow,
  message: TgMessage,
  from: TgUser,
  link: LinkRow,
): Promise<IntakeOutcome> {
  const kind = kindOf(message);
  if (!kind) return "ignored";
  const sender = await senderOf(step, link, from);
  if (!sender) return "ignored";
  const { tx } = step;
  const text = textOf(message);
  const sentAt = new Date(message.date * 1000);
  const open = await lockConversation(tx, chat.id, from.id);
  const live = open && open.expiresAt > step.now ? open : undefined;

  let target: Target | null = null;
  let via: TargetVia | null = null;
  let stickerReplaced = false;
  const named = await namedElevator(step, sender.actor, text);
  if (named === "revoked") stickerReplaced = true;
  else if (named) {
    target = { kind: "elevator", elevatorId: named.id };
    via = named.via;
  }

  if (live?.step === "detail") {
    // The answer to a quick action's question is part of that action, not a new report;
    // anything else (a file, a text naming a lift) is a new report and drops the question.
    if (kind === "text" && text.trim() && !target && !stickerReplaced) {
      await answerDetail(step, chat, live, sender, message, text);
      return "detailed";
    }
    await closeConversation(tx, chat.id, from.id, step.now);
  }
  const typedAnswer = kind === "text" && text.trim().length <= MAX_TYPED_ANSWER;
  if (live && live.step !== "detail" && target && via && typedAnswer) {
    // "L-000123" typed as the answer to the open question names the question's burst too
    // (a photo or a longer text naming a lift is a new report, not an answer).
    await answerQuestion(step, chat, live, sender, target, via, null);
  } else if (live?.step === "search" && kind === "text" && !stickerReplaced) {
    // The search words are a reply to the bot, not a report: they are not kept as a message.
    await searchAnswer(step, chat, live, sender, message, text);
    return "searched";
  }

  // Text or a voice note while "which lift?" is open answers it (F2): it joins the question's
  // report, and its words are searched in the register right away (a voice note's once heard).
  // A long text is a new report (it asks again), and a word or two ("ok") is chat, not an answer.
  const typedAddress =
    kind === "text" && text.trim().length >= MIN_ANSWER && text.trim().length <= MAX_ANSWER;
  const answering =
    live?.step === "pick" && !target && !stickerReplaced && (typedAddress || SPOKEN.has(kind));
  let burstRootId: string | null = answering && live ? live.rootMessageId : null;
  if (!target && !burstRootId) {
    const previous = await selectLastMessage(tx, chat.id, from.id);
    const rootId = burstRoot({ mediaGroupId: message.media_group_id ?? null, sentAt }, previous);
    const root = rootId ? await selectMessage(tx, rootId) : undefined;
    if (root) {
      burstRootId = root.id;
      const inherited = root.status === "ready" ? targetOf(root) : null;
      if (inherited) {
        target = inherited;
        via = "burst";
      }
    }
  }

  let options: PickerOptions | null = null;
  if (!target && !burstRootId) {
    if (kind === "text" && !stickerReplaced) {
      const short = text.trim().length < MIN_REPORT_TEXT;
      const probe = short ? await namesSomething(step, sender.actor, chat, text) : false;
      if (!worthAsking(kind, text, probe)) return "chatter";
    }
    const recent = await countMessagesSince(
      tx,
      chat.id,
      from.id,
      new Date(sentAt.getTime() - 10 * 60_000),
    );
    // A flood of reports is still kept, but the bot stops asking (office review sorts them).
    if (recent < MAX_ASKS_PER_10_MIN) options = await pickerOptions(step, sender.actor, chat, text);
  }

  const id = newId(step.now);
  const inserted = await insertMessage(tx, {
    id,
    chatId: chat.id,
    tgMessageId: message.message_id,
    tgUserId: from.id,
    userId: link.userId,
    mediaGroupId: message.media_group_id ?? null,
    kind,
    text: text || null,
    sentAt,
    burstRootId,
    target,
    via,
  });
  if (!inserted) return "ignored";
  if (target) await announceReady(tx, [id]);
  await recordAudit(tx, sender.actor, {
    action: "telegram.message.receive",
    entityType: "telegram_message",
    entityId: id,
    after: { chatId: chat.id, kind, ...(target ? { target, via } : {}), burstRootId },
  });
  const file = mediaOf(message);
  const mediaId = newId(step.now);
  if (file) {
    const stored = await insertMedia(tx, {
      id: mediaId,
      messageId: id,
      tgFileId: file.fileId,
      tgFileUniqueId: file.fileUniqueId,
      kind: file.kind,
      sizeBytes: file.sizeBytes,
    });
    if (stored) {
      await emit(tx, null, {
        type: MEDIA_RECEIVED,
        aggregateType: "telegram_media",
        aggregateId: mediaId,
        payload: { mediaId },
      });
    }
  }

  if (target && (via === "code" || via === "qr") && (!live || live.step === "detail")) {
    await queueMessage(tx, {
      cause: ["saved", message.chat.id, message.message_id],
      tgChatId: message.chat.id,
      replyTo: message.message_id,
      text: sender.t("saved", { target: await targetLabel(step, sender.actor, target) }),
      ...keyboardFor(sender, target, id),
    });
  }
  if (answering && live && kind === "text") {
    await answerWithWords(step, chat, sender, live, {
      cause: ["ask", message.chat.id, message.message_id],
      words: text,
      replyTo: message.message_id,
      heard: false,
    });
  }
  if (options) {
    await ask(step, chat, sender, {
      cause: ["ask", message.chat.id, message.message_id],
      rootMessageId: id,
      options,
      replyTo: message.message_id,
      lead: stickerReplaced ? sender.t("stickerReplaced") : null,
      replaces: open,
    });
  }
  return "accepted";
}

/**
 * A voice note's transcript answers its sender's open "which lift?" question
 * when the note was sent to it (F2): the matches as buttons, or "not found".
 * Runs in the transcript's transaction; anything else is left alone.
 */
export async function answerFromTranscript(
  step: IntakeStep,
  messageId: string,
  transcript: string,
): Promise<"asked" | "skipped"> {
  const { tx } = step;
  const first = await selectMessage(tx, messageId);
  if (!first || !SPOKEN.has(first.kind) || !first.userId) return "skipped";
  // The question first (as a button press does), then the message as it is under that lock.
  const open = await lockConversation(tx, first.chatId, first.tgUserId);
  const row = open ? await selectMessage(tx, messageId) : undefined;
  if (
    !row ||
    row.status !== "awaiting_target" ||
    !open ||
    open.step !== "pick" ||
    open.expiresAt <= step.now ||
    open.rootMessageId !== (row.burstRootId ?? row.id)
  ) {
    return "skipped";
  }
  const chat = await selectChatById(tx, row.chatId);
  const link = await selectLiveLinkByTg(tx, row.tgUserId);
  if (chat?.status !== "approved" || !link || link.userId !== row.userId) return "skipped";
  const sender = await senderOf(step, link, {});
  if (!sender) return "skipped";
  if (!transcript.trim()) {
    // Nothing heard (silence, or the provider refused it): ask for the address in writing.
    await queueMessage(tx, {
      cause: ["heard", row.id],
      tgChatId: chat.tgChatId,
      replyTo: row.tgMessageId,
      text: sender.t("notHeard"),
    });
    return "asked";
  }
  await answerWithWords(step, chat, sender, open, {
    cause: ["heard", row.id],
    words: transcript,
    replyTo: row.tgMessageId,
    heard: true,
  });
  return "asked";
}

/** The register matches for words sent to an open question, asked again; else "not found". */
async function answerWithWords(
  step: IntakeStep,
  chat: ChatRow,
  sender: Sender,
  open: ConversationRow,
  answer: { cause: readonly (string | number)[]; words: string; replyTo: number; heard: boolean },
): Promise<void> {
  const parsed = pickerOptionsSchema.safeParse(open.options);
  const list = parsed.success ? parsed.data.list : "elevators";
  const options = await matchOptions(step, sender.actor, list, answer.words);
  const quote = quoteOf(answer.words);
  if (options.items.length > 0) {
    await ask(step, chat, sender, {
      cause: answer.cause,
      rootMessageId: open.rootMessageId,
      options,
      replyTo: answer.replyTo,
      lead: answer.heard ? sender.t("heard", { words: quote }) : null,
      replaces: open,
    });
    return;
  }
  await queueMessage(step.tx, {
    cause: answer.cause,
    tgChatId: chat.tgChatId,
    replyTo: answer.replyTo,
    text: sender.t(list === "projects" ? "notFoundProject" : "notFoundLift", { words: quote }),
  });
}

function quoteOf(words: string): string {
  const flat = words.replace(/\s+/g, " ").trim();
  return flat.length > 60 ? `${flat.slice(0, 59)}…` : flat;
}

/** A button press on one of the bot's questions. */
export async function answerButton(
  step: IntakeStep,
  chat: ChatRow,
  callback: Callback,
  link: LinkRow,
): Promise<IntakeOutcome> {
  const { tx } = step;
  const tgChatId = chat.tgChatId;
  const toast = (text: string) =>
    queueMessage(tx, {
      cause: ["cb", callback.id],
      tgChatId,
      text,
      callbackId: callback.id,
      toast: true,
    });
  const sender = await senderOf(step, link, callback.from);
  if (!sender) return "ignored";
  const conversation = await lockConversation(tx, chat.id, callback.from.id);
  const prompt = conversation ? await selectOutbound(tx, conversation.promptOutboundId) : undefined;
  // A button counts only for the person asked, on the question's own message.
  if (
    !conversation ||
    !prompt?.tgMessageId ||
    prompt.tgMessageId !== callback.message?.message_id
  ) {
    await toast(sender.t("notYours"));
    return "button_refused";
  }
  const parsedOptions = pickerOptionsSchema.safeParse(conversation.options);
  if (conversation.step === "detail" || !parsedOptions.success) {
    await toast(sender.t("notYours"));
    return "button_refused";
  }
  const options = parsedOptions.data;
  const root = await selectMessage(tx, conversation.rootMessageId);
  const base = {
    cause: ["cb", callback.id] as const,
    rootMessageId: conversation.rootMessageId,
    callbackId: callback.id,
    clearMessageId: prompt.tgMessageId,
    replaces: conversation,
  };
  if (conversation.expiresAt <= step.now) {
    await ask(step, chat, sender, {
      ...base,
      options,
      replyTo: root?.tgMessageId,
      lead: sender.t("expired"),
    });
    return "button_expired";
  }
  const choice = decodeChoice(callback.data);
  if (!choice) {
    await toast(sender.t("notYours"));
    return "button_refused";
  }
  switch (choice.kind) {
    case "option": {
      const item = options.items[choice.index];
      if (!item) {
        await toast(sender.t("notYours"));
        return "button_refused";
      }
      // The sender's permissions now, not when asked: a revoked reader can't tag anything.
      if (!can(sender.actor, options.list === "elevators" ? "register.read" : "projects.read")) {
        await toast(sender.t("notYours"));
        return "button_refused";
      }
      const target: Target =
        options.list === "elevators"
          ? { kind: "elevator", elevatorId: item.id }
          : { kind: "project", projectId: item.id };
      await answerQuestion(step, chat, conversation, sender, target, "picked", {
        callbackId: callback.id,
        clearMessageId: prompt.tgMessageId,
        label: item.label,
      });
      return "button";
    }
    case "general":
      await answerQuestion(step, chat, conversation, sender, { kind: "none" }, "picked", {
        callbackId: callback.id,
        clearMessageId: prompt.tgMessageId,
        label: null,
      });
      return "button";
    case "other":
      await queueMessage(tx, {
        cause: base.cause,
        tgChatId,
        text: sender.t("askSearch"),
        ...(root ? { replyTo: root.tgMessageId } : {}),
        callbackId: callback.id,
        clearMessageId: prompt.tgMessageId,
      });
      await saveConversation(tx, {
        chatId: chat.id,
        tgUserId: callback.from.id,
        step: "search",
        rootMessageId: conversation.rootMessageId,
        options,
        promptOutboundId: causeId(...base.cause),
        expiresAt: new Date(step.now.getTime() + QUESTION_MS),
        at: step.now,
      });
      return "button";
    case "not_lift":
    case "lift": {
      const list = choice.kind === "lift" ? "elevators" : "projects";
      await ask(step, chat, sender, {
        ...base,
        options: await listOptions(step, sender.actor, list, root?.text ?? ""),
        replyTo: root?.tgMessageId,
        lead: null,
      });
      return "button";
    }
  }
}

/** The lift a message names itself: a lift code, else a sticker link. */
async function namedElevator(
  step: IntakeStep,
  actor: ActorContext,
  text: string,
): Promise<{ id: string; via: "code" | "qr" } | "revoked" | null> {
  if (!text || !can(actor, "register.read")) return null;
  const byCode = await findElevatorByCode(step.tx, actor, { text });
  if (byCode) return { id: byCode.id, via: "code" };
  const token = qrTokenIn(text);
  if (!token) return null;
  try {
    const found = await resolveQrToken(step.tx, actor, token);
    return found.kind === "live" ? { id: found.elevatorId, via: "qr" } : "revoked";
  } catch (error) {
    if (error instanceof NotFound) return null;
    throw error;
  }
}

/** Whether a short text names a lift or a project at all (else it's chat, not a report). */
async function namesSomething(
  step: IntakeStep,
  actor: ActorContext,
  chat: ChatRow,
  text: string,
): Promise<boolean> {
  if (can(actor, "register.read")) {
    if ((await matchElevators(step.tx, actor, { q: text, limit: 1 })).length > 0) return true;
  }
  if (chat.context === "installation" && can(actor, "projects.read")) {
    const q = text.trim().slice(0, 100);
    if (q && (await listProjects(step.tx, actor, { open: true, q, limit: 1 })).length > 0) {
      return true;
    }
  }
  return false;
}

/** The first question's choices: projects in an installation group, else lifts. */
async function pickerOptions(
  step: IntakeStep,
  actor: ActorContext,
  chat: ChatRow,
  text: string,
): Promise<PickerOptions> {
  if (chat.context === "installation") {
    const projects = await listOptions(step, actor, "projects", text);
    if (projects.items.length > 0) return projects;
  }
  return listOptions(step, actor, "elevators", text);
}

const MAX_OPTIONS = 5;

/** Only what the words match (no fallback list): lifts, or open projects. */
async function matchOptions(
  step: IntakeStep,
  actor: ActorContext,
  list: PickerOptions["list"],
  words: string,
): Promise<PickerOptions> {
  const q = words.trim().slice(0, 1000);
  if (!q) return { list, items: [] };
  if (list === "projects") {
    if (!can(actor, "projects.read")) return { list, items: [] };
    const projects = await listProjects(step.tx, actor, {
      open: true,
      q: q.slice(0, 100),
      limit: MAX_OPTIONS,
    });
    return {
      list,
      items: projects.map((p) => ({ id: p.id, label: `${p.number} · ${p.title}`.slice(0, 200) })),
    };
  }
  if (!can(actor, "register.read")) return { list, items: [] };
  const matches = await matchElevators(step.tx, actor, { q, limit: MAX_OPTIONS });
  return { list, items: matches.map((m) => ({ id: m.id, label: liftLabel(m) })) };
}

function liftLabel(m: { internalCode: string; label: string }): string {
  return [m.internalCode, m.label].filter(Boolean).join(" · ").slice(0, 200);
}

async function listOptions(
  step: IntakeStep,
  actor: ActorContext,
  list: PickerOptions["list"],
  text: string,
): Promise<PickerOptions> {
  if (list === "projects") {
    if (!can(actor, "projects.read")) return { list, items: [] };
    const q = text.trim().slice(0, 100);
    let projects = q
      ? await listProjects(step.tx, actor, { open: true, q, limit: MAX_OPTIONS })
      : [];
    if (projects.length === 0) {
      projects = await listProjects(step.tx, actor, { open: true, limit: MAX_OPTIONS });
    }
    return {
      list,
      items: projects.map((p) => ({ id: p.id, label: `${p.number} · ${p.title}`.slice(0, 200) })),
    };
  }
  if (!can(actor, "register.read")) return { list, items: [] };
  const preferIds = can(actor, "servicing.read") ? await listMyElevatorIds(step.tx, actor) : [];
  const matches = await matchElevators(step.tx, actor, {
    q: text,
    preferIds: preferIds.slice(0, 500),
    limit: MAX_OPTIONS,
  });
  return {
    list,
    items: matches.map((m) => ({
      id: m.id,
      label: [m.internalCode, m.label].filter(Boolean).join(" · ").slice(0, 200),
    })),
  };
}

async function targetLabel(step: IntakeStep, actor: ActorContext, target: Target): Promise<string> {
  if (target.kind !== "elevator") return "";
  const [found] = await matchElevators(step.tx, actor, {
    q: "",
    preferIds: [target.elevatorId],
    limit: 1,
  });
  return found ? [found.internalCode, found.label].filter(Boolean).join(" · ") : "";
}

function keyboardOf(options: PickerOptions, t: Translate): InlineKeyboard {
  const rows = options.items.map((item, index) => [
    { text: buttonLabel(item.label), data: encodeChoice({ kind: "option", index }) },
  ]);
  const extras =
    options.list === "elevators"
      ? [
          { text: t("buttonOther"), data: encodeChoice({ kind: "other" }) },
          { text: t("buttonNotLift"), data: encodeChoice({ kind: "not_lift" }) },
        ]
      : [
          { text: t("buttonLift"), data: encodeChoice({ kind: "lift" }) },
          { text: t("buttonGeneral"), data: encodeChoice({ kind: "general" }) },
        ];
  return [...rows, extras];
}

/** Asks "which lift / project?" and opens (or replaces) the sender's question. */
async function ask(
  step: IntakeStep,
  chat: ChatRow,
  sender: Sender,
  question: {
    cause: readonly (string | number)[];
    rootMessageId: string;
    options: PickerOptions;
    replyTo?: number | undefined;
    lead: string | null;
    callbackId?: string;
    clearMessageId?: number;
    replaces?: ConversationRow | undefined;
  },
): Promise<void> {
  const { t } = sender;
  const body =
    question.options.list === "projects"
      ? t("askProject")
      : question.options.items.length > 0
        ? t("askLift")
        : t("askLiftNoMatch");
  let clearMessageId = question.clearMessageId;
  if (clearMessageId === undefined && question.replaces && !question.replaces.closedAt) {
    // A newer question replaces the open one: its buttons go away.
    const old = await selectOutbound(step.tx, question.replaces.promptOutboundId);
    if (old?.tgMessageId) clearMessageId = old.tgMessageId;
  }
  await queueMessage(step.tx, {
    cause: question.cause,
    tgChatId: chat.tgChatId,
    text: question.lead ? `${question.lead}\n${body}` : body,
    keyboard: keyboardOf(question.options, t),
    ...(question.replyTo ? { replyTo: question.replyTo } : {}),
    ...(question.callbackId ? { callbackId: question.callbackId } : {}),
    ...(clearMessageId ? { clearMessageId } : {}),
  });
  await saveConversation(step.tx, {
    chatId: chat.id,
    tgUserId: sender.link.tgUserId,
    step: "pick",
    rootMessageId: question.rootMessageId,
    options: question.options,
    promptOutboundId: causeId(...question.cause),
    expiresAt: new Date(step.now.getTime() + QUESTION_MS),
    at: step.now,
  });
}

/** The answer to "write the address or code": the matches as a new question. */
async function searchAnswer(
  step: IntakeStep,
  chat: ChatRow,
  conversation: ConversationRow,
  sender: Sender,
  message: TgMessage,
  text: string,
): Promise<void> {
  const cause = ["search", message.chat.id, message.message_id];
  const matches =
    can(sender.actor, "register.read") && text.trim()
      ? await matchElevators(step.tx, sender.actor, { q: text, limit: MAX_OPTIONS })
      : [];
  if (matches.length === 0) {
    await queueMessage(step.tx, {
      cause,
      tgChatId: chat.tgChatId,
      replyTo: message.message_id,
      text: sender.t("searchNone"),
    });
    return;
  }
  await ask(step, chat, sender, {
    cause,
    rootMessageId: conversation.rootMessageId,
    options: {
      list: "elevators",
      items: matches.map((m) => ({
        id: m.id,
        label: [m.internalCode, m.label].filter(Boolean).join(" · ").slice(0, 200),
      })),
    },
    replyTo: message.message_id,
    lead: null,
  });
}

/** Sets the question's burst to the answer, closes it, and confirms to the sender (F7). */
async function answerQuestion(
  step: IntakeStep,
  chat: ChatRow,
  conversation: ConversationRow,
  sender: Sender,
  target: Target,
  via: TargetVia,
  press: { callbackId: string; clearMessageId: number; label: string | null } | null,
): Promise<void> {
  const { tx } = step;
  const ready = await setBurstTarget(tx, conversation.rootMessageId, target, via);
  const count = ready.length;
  await announceReady(tx, ready);
  await closeConversation(tx, chat.id, conversation.tgUserId, step.now);
  await recordAudit(tx, sender.actor, {
    action: "telegram.message.target",
    entityType: "telegram_message",
    entityId: conversation.rootMessageId,
    after: { ...target, via, messages: count },
  });
  const root = await selectMessage(tx, conversation.rootMessageId);
  const label = press?.label ?? (await targetLabel(step, sender.actor, target));
  const text =
    target.kind === "none" ? sender.t("savedGeneral") : sender.t("saved", { target: label });
  let clearMessageId = press?.clearMessageId;
  if (!clearMessageId) {
    const prompt = await selectOutbound(tx, conversation.promptOutboundId);
    if (prompt?.tgMessageId) clearMessageId = prompt.tgMessageId;
  }
  await queueMessage(tx, {
    cause: press ? ["cb", press.callbackId] : ["answered", conversation.promptOutboundId],
    tgChatId: chat.tgChatId,
    text,
    ...keyboardFor(sender, target, conversation.rootMessageId),
    ...(root ? { replyTo: root.tgMessageId } : {}),
    ...(press ? { callbackId: press.callbackId } : {}),
    ...(clearMessageId ? { clearMessageId } : {}),
  });
}

/** The quick action buttons under a "Saved for …" confirmation (F6), if the sender may use any. */
function keyboardFor(sender: Sender, target: Target, messageId: string) {
  const keyboard = quickActions(sender, target, messageId);
  return keyboard ? { keyboard } : {};
}

/** Messages that now have a target go to the structurer (phase 6). */
async function announceReady(tx: DbExecutor, messageIds: readonly string[]): Promise<void> {
  for (const messageId of messageIds) {
    await emit(tx, null, {
      type: MESSAGE_READY,
      aggregateType: "telegram_message",
      aggregateId: messageId,
      payload: { messageId },
    });
  }
}
