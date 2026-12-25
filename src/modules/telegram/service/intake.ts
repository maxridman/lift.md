import { recordAudit } from "@/modules/audit";
import { getProject, listProjects } from "@/modules/projects";
import {
  findElevatorByCode,
  findElevatorsNear,
  liftCodesIn,
  listElevators,
  matchElevators,
  resolveQrToken,
} from "@/modules/register";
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
  insertMedia,
  insertMessage,
  lockConversation,
  lockSender,
  type ConversationRow,
  type MessageRow,
  saveConversation,
  selectLastMessage,
  selectMessage,
  setBurstLift,
  setBurstTarget,
  type Target,
  targetOf,
  type TargetVia,
} from "../db/messages";
import { selectTranscript } from "../db/suggestions";
import { selectOutbound } from "../db/outbound";
import { causeId } from "../engine/ids";
import { saysNoLift, saysNoPower, saysRescue, saysStopped } from "../engine/actions";
import { saysMoreThanCode } from "../engine/structure";
import {
  burstRoot,
  buttonLabel,
  decodeChoice,
  encodeChoice,
  kindOf,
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
import { MEDIA_RECEIVED } from "./media-events";
import { queueMessage, retireQuestion } from "./outbound";
import {
  answerDetail,
  closeFromVoice,
  isCloseQuestion,
  quickActions,
  recordRescue,
} from "./actions";
import { type IntakeStep, type Sender, senderOf, type Translate } from "./sender";
import { MESSAGE_READY } from "./structure";
import { askMediaWordsNow, joinVisit } from "./visits";
import { selectSenderOpenVisit, selectVisit } from "../db/visits";
import { todayInChisinau } from "@/platform/dates";
import {
  addressLabel,
  addressQuery,
  entranceFirst,
  type Understanding,
} from "../engine/understand";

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
  | "action"
  | "no_lift";

type Callback = NonNullable<TgUpdate["callback_query"]>;

const SPOKEN = new Set<string>(["voice", "audio"]);
/** Pictures and films: they need words (the lift and the problem) to be a report. */
const MEDIA = new Set<string>(["photo", "video", "document"]);
/** A report's words wait to be understood (the `telegram.understand` job, then `replyToWords`). */
export const WORDS_READY = "telegram.words.ready.v1";
/**
 * A report naming no lift offers the sender's open visit's lift first (Max
 * 2026-12-14) if their last report in the chat, on that visit, is this recent.
 */
const VISIT_FOLLOW_MS = 60 * 60_000;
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
  /** quiet: the bot asks nothing about this message (it @mentions colleagues: a task). */
  opts: { quiet?: boolean } = {},
): Promise<IntakeOutcome> {
  const kind = kindOf(message);
  if (!kind) return "ignored";
  // A location finds lifts; an installation group's reports are about projects.
  if (kind === "location" && chat.context === "installation") return "ignored";
  const text = textOf(message);
  const forwarded = message.forward_origin !== undefined;
  const sender = await senderOf(step, link, from, { text, forwarded });
  if (!sender) return "ignored";
  const { tx } = step;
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

  // A photo or voice note while the close flow asks for a part photo or the reason answers
  // it (bot v2): it joins that visit, and the question stays open until words arrive.
  const closing =
    live?.step === "detail" &&
    !opts.quiet &&
    !target &&
    !stickerReplaced &&
    isCloseQuestion(live) &&
    (SPOKEN.has(kind) || MEDIA.has(kind));
  if (live?.step === "detail" && !opts.quiet) {
    // The answer to a quick action's question is part of that action, not a new report;
    // anything else (a file, a text naming a lift) is a new report and drops the question.
    if (kind === "text" && text.trim() && !target && !stickerReplaced) {
      await answerDetail(step, chat, live, sender, message, text);
      return "detailed";
    }
    if (!closing) await closeConversation(tx, chat.id, from.id, step.now);
  }
  let closingVisitId: string | null = null;
  if (closing && live) {
    // The question's own visit, not the sender's latest: the answer belongs to that lift.
    const root = await selectMessage(tx, live.rootMessageId);
    const rootTarget = root ? targetOf(root) : null;
    if (root?.visitId && rootTarget?.kind === "elevator") {
      target = rootTarget;
      via = "visit";
      closingVisitId = root.visitId;
    }
  }
  if (kind === "location") return locationReport(step, chat, sender, message, live ?? open, sentAt);
  // "Just a spare part" or "not a lift" typed to "which lift?" (Max 2026-12-20): the report is
  // kept with no lift for the office to check, instead of searched as an address.
  if (
    live &&
    (live.step === "pick" || live.step === "search") &&
    kind === "text" &&
    !target &&
    !stickerReplaced &&
    !opts.quiet &&
    asksForElevator(live) &&
    saysNoLift(text)
  ) {
    await answerQuestion(step, chat, live, sender, { kind: "none" }, "picked", null);
    await dropAnswer(step, chat, message);
    return "no_lift";
  }
  const typedAnswer = kind === "text" && text.trim().length <= MAX_TYPED_ANSWER;
  const answersByCode =
    !!live && live.step !== "detail" && !!target && !!via && typedAnswer && !opts.quiet;
  if (answersByCode && target && via && live) {
    // "L10001" typed as the answer to the open question names the question's burst too
    // (a photo or a longer text naming a lift is a new report, not an answer).
    await answerQuestion(step, chat, live, sender, target, via, null);
  } else if (live?.step === "search" && kind === "text" && !stickerReplaced && !opts.quiet) {
    // The search words are a reply to the bot, not a report: they are not kept as a message.
    await searchAnswer(step, chat, live, sender, message, text);
    return "searched";
  }

  // Text or a voice note while "which lift?" is open answers it (F2): it joins the question's
  // report, and its words are searched in the register right away (a voice note's once heard).
  // A long text is a new report (it asks again), and a word or two ("ok") is chat, not an answer.
  const typedAddress =
    kind === "text" && text.trim().length >= MIN_ANSWER && text.trim().length <= MAX_ANSWER;
  // A voice note also answers "write the address or code" (after Other), once heard.
  const answering =
    !opts.quiet &&
    !target &&
    !stickerReplaced &&
    ((live?.step === "pick" && (typedAddress || SPOKEN.has(kind))) ||
      (live?.step === "search" && SPOKEN.has(kind)));
  let burstRootId: string | null = answering && live ? live.rootMessageId : null;
  if (!target && !burstRootId) {
    const previous = await selectLastMessage(tx, chat.id, from.id);
    const rootId = burstRoot({ mediaGroupId: message.media_group_id ?? null, sentAt }, previous);
    const root = rootId ? await selectMessage(tx, rootId) : undefined;
    const inherited = root?.status === "ready" ? targetOf(root) : null;
    // "No lift" answered that report, not what comes next (Max 2026-12-20: a video forwarded
    // after "just a part" got no question): a new file or text is asked about, unless it is
    // the same album.
    const sameAlbum = !!message.media_group_id && message.media_group_id === previous?.mediaGroupId;
    if (root && !(inherited?.kind === "none" && !sameAlbum)) {
      burstRootId = root.id;
      if (inherited) {
        target = inherited;
        via = "burst";
      }
    }
  }

  // Bot v2 (ADR-091, Max 2026-12-17): in the maintenance group, a message naming no lift goes
  // to the sender's open visit (their latest), until they or the day close it.
  if (!target && !burstRootId && !opts.quiet && chat.context === "maintenance") {
    const visiting = await selectSenderOpenVisit(tx, chat.id, from.id, todayInChisinau(step.now));
    if (visiting) {
      target = { kind: "elevator", elevatorId: visiting.elevatorId };
      via = "visit";
    }
  }

  // A task message (quiet) about no lift is not a field report: nothing to keep or review.
  if (opts.quiet && !target && !burstRootId) return "ignored";
  let options: PickerOptions | null = null;
  if (!target && !burstRootId) {
    if (kind === "text" && !stickerReplaced) {
      const short = text.trim().length < MIN_REPORT_TEXT;
      const probe = short ? await namesSomething(step, sender.actor, chat, text) : false;
      if (!worthAsking(kind, text, probe)) return "chatter";
    }
    // Bot v2 (Max 2026-12-17): no limit on questions; every report gets its answer.
    if (!opts.quiet) {
      // The lift of the sender's open visit is offered first (Max 2026-12-14).
      const visiting = await openVisitOf(step, chat, from.id, sentAt);
      options = await pickerOptions(step, sender.actor, chat, text, visiting);
    }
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
    forwarded,
    // An address typed to answer "which lift?" only picks the lift (CRM revision 2 T1):
    // it is never structured into a note on the lift's card.
    // A code typed as the answer is marked too, unless it also says what is wrong.
    // An answer that also says the elevator is stopped keeps those words for the office.
    answersQuestion:
      kind === "text" &&
      ((answering && !saysStopped(text) && !saysNoPower(text)) ||
        (answersByCode && !saysMoreThanCode(text))),
  });
  if (!inserted) return "ignored";
  if (target) await announceReady(tx, [id]);
  if (target?.kind === "elevator") {
    // One visit and one live card per lift a day: the card says it was saved (Max 2026-12-14).
    const visitRow = await joinVisit(step, sender.actor, {
      chat,
      elevatorId: target.elevatorId,
      userId: link.userId,
      messageIds: [id],
    });
    // People freed from the lift: recorded for statistics and the visit closed, nothing
    // for the office (CRM revision 2 T1, Max 2026-12-15).
    if (visitRow && kind === "text" && saysRescue(text)) {
      await recordRescue(step, sender, chat, id, visitRow, text);
    }
    // Photos with no words yet: what is the problem? Asked at once (bot v2, Max 2026-12-17).
    const answersClose = !!visitRow && !!live && closingVisitId === visitRow.id;
    if (visitRow && MEDIA.has(kind) && !text.trim() && !answersClose) {
      await askMediaWordsNow(tx, visitRow.id, step.now);
    }
    if (answersClose && live) {
      if (SPOKEN.has(kind)) await closeFromVoice(step, chat, live, sender, message);
      // A photo's caption is the answer's words; a bare photo waits for them.
      else if (text.trim()) await answerDetail(step, chat, live, sender, message, text);
    }
  }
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

  // With a model, the bot answers once it has read the words (the job); a voice note always
  // waits for its transcript (`telegram.transcript.ready.v1` runs the same job).
  const defer = step.understands === true && text.trim().length > 0 && !SPOKEN.has(kind);
  if (answering && live && kind === "text") {
    if (defer) await wordsReady(tx, id);
    else {
      await answerWithWords(step, chat, sender, live, {
        cause: ["ask", message.chat.id, message.message_id],
        words: text,
        replyTo: message.message_id,
        heard: false,
      });
    }
  }
  // A voice note's question waits for its transcript (one question that repeats what was
  // said, not a blind one now and another once heard), when voice notes are transcribed.
  const heardLater = step.hears === true && SPOKEN.has(kind);
  if (options && defer) await wordsReady(tx, id);
  else if (options && !heardLater) {
    await ask(step, chat, sender, {
      cause: ["ask", message.chat.id, message.message_id],
      rootMessageId: id,
      options,
      replyTo: message.message_id,
      lead: stickerReplaced ? sender.t("stickerReplaced") : null,
      // A photo or video alone: the lift and the problem are both asked (CRM revision 2 T1).
      ...(MEDIA.has(kind) && !text.trim() && options.list === "elevators"
        ? { body: sender.t("askMediaWords") }
        : {}),
      replaces: open,
    });
  }
  return "accepted";
}

/**
 * The bot's answer to a report's words once they are understood (the
 * `telegram.understand` job): text deferred by `intakeReport` when a model is
 * set, or a voice note's transcript. Answers the sender's open "which lift?"
 * question for that report, or asks it for a report that names no lift yet.
 * `understood` is the model's reading (null: no model, or it failed): with
 * it the bot repeats back the problem and the address and searches the
 * register with the address; without it, with the raw words. Runs in one
 * transaction; anything else (a report with its lift, a stale question) is
 * left alone.
 */
export async function replyToWords(
  step: IntakeStep,
  messageId: string,
  words: string,
  understood: Understanding | null,
): Promise<"asked" | "skipped"> {
  const { tx } = step;
  const first = await selectMessage(tx, messageId);
  if (!first?.userId) return "skipped";
  // One reply to a sender at a time, then the question (as a button press locks it), then the
  // message as it is under those locks.
  await lockSender(tx, first.chatId, first.tgUserId);
  const locked = await lockConversation(tx, first.chatId, first.tgUserId);
  const row = await selectMessage(tx, messageId);
  if (!row) return "skipped";
  const verdict = await replyKind(tx, row, locked, step.now);
  if (verdict === "skip") return "skipped";
  const answering = verdict === "answer" ? locked : undefined;
  const chat = await selectChatById(tx, row.chatId);
  const link = await selectLiveLinkByTg(tx, row.tgUserId);
  if (chat?.status !== "approved" || !link || link.userId !== row.userId) return "skipped";
  const spoken = SPOKEN.has(row.kind);
  const transcript = spoken ? await selectTranscript(tx, row.id) : undefined;
  const sender = await senderOf(
    step,
    link,
    {},
    {
      text: words,
      spokenLanguage: transcript?.language ?? null,
      forwarded: row.forwarded,
    },
  );
  if (!sender) return "skipped";
  const base = {
    cause: ["understood", row.id] as const,
    rootMessageId: answering?.rootMessageId ?? row.id,
    replyTo: row.tgMessageId,
    replaces: locked,
  };
  const parsed = answering ? pickerOptionsSchema.safeParse(answering.options) : undefined;
  const list: PickerOptions["list"] = parsed?.success
    ? parsed.data.list
    : chat.context === "installation"
      ? "projects"
      : "elevators";

  if (!words.trim()) {
    // Nothing heard (silence, or the provider refused it): ask for the address in writing.
    if (answering) {
      await queueMessage(tx, {
        cause: base.cause,
        tgChatId: chat.tgChatId,
        replyTo: row.tgMessageId,
        text: sender.t("notHeard"),
      });
    } else {
      const options = await pickerOptions(step, sender.actor, chat, "");
      await ask(step, chat, sender, {
        ...base,
        options,
        lead: spoken ? sender.t("notHeard") : null,
      });
    }
    return "asked";
  }

  if (!understood || (answering && list === "lifts")) {
    if (answering) {
      await answerWithWords(step, chat, sender, answering, {
        cause: base.cause,
        words,
        replyTo: row.tgMessageId,
        heard: spoken,
      });
    } else {
      const options = await pickerOptions(step, sender.actor, chat, words);
      await ask(step, chat, sender, {
        ...base,
        options,
        lead: spoken ? sender.t("heard", { words: quoteOf(words) }) : null,
      });
    }
    return "asked";
  }

  // Understood: repeat back what and where, like a dispatcher, then the lifts at that address.
  const { t } = sender;
  const address = addressLabel(understood, {
    block: t("blockShort"),
    entrance: t("entranceShort"),
  });
  const named = Boolean(address || understood.liftCode);
  let options: PickerOptions;
  if (list === "projects") {
    options = await matchOptions(step, sender.actor, chat, "projects", words);
    if (options.items.length === 0 && !answering) {
      options = await listOptions(step, sender.actor, chat, "projects", "");
    }
  } else {
    options = named
      ? await matchOptions(step, sender.actor, chat, "elevators", addressQuery(understood))
      : await listOptions(step, sender.actor, chat, "elevators", "");
    // The matches' labels are "<code> · <address>, <entrance>": the entrance said comes first.
    options = {
      ...options,
      items: entranceFirst(options.items, understood.entrance),
    };
  }
  const heardLine = understood.problem
    ? address
      ? t("understoodProblemAt", { problem: understood.problem, address })
      : t("understoodProblem", { problem: understood.problem })
    : address
      ? t("understoodAt", { address })
      : null;
  let body: string;
  if (list === "projects") body = t("askProject");
  else if (!named) body = t("askAddress");
  else if (
    options.items.length === 0 ||
    (understood.house && !hasHouse(options, understood.house))
  ) {
    // The house said is not there: say so (other houses on the street stay as buttons).
    body = t("notInRegister", { address: address ?? understood.liftCode ?? "" });
  } else if (options.items.length === 1) body = t("confirmOne");
  else body = t("pickOne");
  await ask(step, chat, sender, { ...base, options, lead: heardLine, body });
  return "asked";
}

/**
 * A QR sticker read from a report's photo (bot v2, ADR-091): it names the
 * lift like the sticker's link typed in the chat. The sender's open "which
 * lift?" question for that report is answered (and leaves the chat); without
 * one, the report's burst takes the lift and joins its visit. A replaced or
 * unknown sticker, or a report that already has its target, changes nothing.
 */
export async function targetFromSticker(
  step: IntakeStep,
  messageId: string,
  token: string,
): Promise<"targeted" | "skipped"> {
  const { tx } = step;
  const first = await selectMessage(tx, messageId);
  if (!first?.userId) return "skipped";
  await lockSender(tx, first.chatId, first.tgUserId);
  const open = await lockConversation(tx, first.chatId, first.tgUserId);
  const row = await selectMessage(tx, messageId);
  if (row?.status !== "awaiting_target") return "skipped";
  const chat = await selectChatById(tx, row.chatId);
  const link = await selectLiveLinkByTg(tx, row.tgUserId);
  if (chat?.status !== "approved" || !link || link.userId !== row.userId) return "skipped";
  const sender = await senderOf(step, link, {});
  if (!sender || !can(sender.actor, "register.read")) return "skipped";
  let elevatorId: string;
  try {
    const found = await resolveQrToken(tx, sender.actor, token);
    if (found.kind !== "live") return "skipped";
    elevatorId = found.elevatorId;
    // Only an active lift, as a typed code (an archived or decommissioned one keeps its sticker).
    const [active] = await matchElevators(tx, sender.actor, {
      q: "",
      preferIds: [elevatorId],
      limit: 1,
    });
    if (active?.id !== elevatorId) return "skipped";
  } catch (error) {
    if (error instanceof NotFound) return "skipped";
    throw error;
  }
  const target: Target = { kind: "elevator", elevatorId };
  const rootId = row.burstRootId ?? row.id;
  if (open && open.rootMessageId === rootId && open.step !== "detail") {
    await answerQuestion(step, chat, open, sender, target, "qr", null);
    return "targeted";
  }
  const ready = await setBurstTarget(tx, rootId, target, "qr");
  if (ready.length === 0) return "skipped";
  await announceReady(tx, ready);
  await recordAudit(tx, sender.actor, {
    action: "telegram.message.target",
    entityType: "telegram_message",
    entityId: rootId,
    after: { ...target, via: "qr", messages: ready.length },
  });
  await joinVisit(step, sender.actor, {
    chat,
    elevatorId,
    userId: sender.link.userId,
    messageIds: ready,
  });
  return "targeted";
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
  const quote = quoteOf(answer.words);
  if (parsed.success && list === "lifts") {
    // The project's own lifts, by a word of their code or entrance (bot v2, ADR-092).
    const items = liftsNamed(parsed.data.items, answer.words);
    if (items.length === 1) {
      await answerLift(step, chat, open, sender, parsed.data, items[0]!, null);
      return;
    }
    if (items.length > 1) {
      await ask(step, chat, sender, {
        cause: answer.cause,
        rootMessageId: open.rootMessageId,
        options: { ...parsed.data, items },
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
      text: sender.t("notFoundLift", { words: quote }),
    });
    return;
  }
  const options = await matchOptions(step, sender.actor, chat, list, answer.words);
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
      if (options.list === "lifts") {
        if (!can(sender.actor, "register.read")) {
          await toast(sender.t("notYours"));
          return "button_refused";
        }
        await answerLift(step, chat, conversation, sender, options, item, {
          callbackId: callback.id,
          clearMessageId: prompt.tgMessageId,
        });
        return "button";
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
      if (options.list === "lifts") {
        // "Whole project": the report stays on the project, with no lift.
        await answerLift(step, chat, conversation, sender, options, null, {
          callbackId: callback.id,
          clearMessageId: prompt.tgMessageId,
        });
        return "button";
      }
      await answerQuestion(step, chat, conversation, sender, { kind: "none" }, "picked", {
        callbackId: callback.id,
        clearMessageId: prompt.tgMessageId,
        label: null,
      });
      return "button";
    case "other":
      if (options.list === "lifts") {
        await toast(sender.t("notYours"));
        return "button_refused";
      }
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
      if (options.list === "lifts") {
        await toast(sender.t("notYours"));
        return "button_refused";
      }
      const list = choice.kind === "lift" ? "elevators" : "projects";
      await ask(step, chat, sender, {
        ...base,
        options: await listOptions(step, sender.actor, chat, list, root?.text ?? ""),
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
    const found = await matchElevators(step.tx, actor, {
      q: text,
      limit: 1,
      servicedOn: servicedOn(step, chat),
    });
    if (found.length > 0) return true;
  }
  if (chat.context === "installation" && can(actor, "projects.read")) {
    const q = text.trim().slice(0, 100);
    if (q && (await listProjects(step.tx, actor, { open: true, q, limit: 1 })).length > 0) {
      return true;
    }
  }
  return false;
}

/**
 * The maintenance group only finds lifts a servicing contract covers today
 * (bot v2, Max 2026-12-17: "separate lifts by contract type"); a lift code or
 * sticker still names any lift. Other chats search every active lift.
 */
function servicedOn(step: IntakeStep, chat: ChatRow): string | undefined {
  return chat.context === "maintenance" ? todayInChisinau(step.now) : undefined;
}

/** The first question's choices: projects in an installation group, else lifts. */
async function pickerOptions(
  step: IntakeStep,
  actor: ActorContext,
  chat: ChatRow,
  text: string,
  visiting: string | null = null,
): Promise<PickerOptions> {
  if (chat.context === "installation") {
    const projects = await listOptions(step, actor, chat, "projects", text);
    if (projects.items.length > 0) return projects;
  }
  return listOptions(step, actor, chat, "elevators", text, visiting);
}

const MAX_OPTIONS = 5;

/** Only what the words match (no fallback list): lifts, or open projects. */
async function matchOptions(
  step: IntakeStep,
  actor: ActorContext,
  chat: ChatRow,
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
  const matches = await matchElevators(step.tx, actor, {
    q,
    limit: MAX_OPTIONS,
    servicedOn: servicedOn(step, chat),
  });
  return { list, items: matches.map((m) => ({ id: m.id, label: liftLabel(m) })) };
}

function liftLabel(m: { internalCode: string; label: string }): string {
  return [m.internalCode, m.label].filter(Boolean).join(" · ").slice(0, 200);
}

async function listOptions(
  step: IntakeStep,
  actor: ActorContext,
  chat: ChatRow,
  list: PickerOptions["list"],
  text: string,
  visiting: string | null = null,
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
  const mine = can(actor, "servicing.read") ? await listMyElevatorIds(step.tx, actor) : [];
  const preferIds = visiting ? [visiting, ...mine.filter((id) => id !== visiting)] : mine;
  const matches = await matchElevators(step.tx, actor, {
    q: text,
    preferIds: preferIds.slice(0, 500),
    limit: MAX_OPTIONS,
    servicedOn: servicedOn(step, chat),
  });
  // The open visit's lift goes first, when it is among the matches.
  matches.sort((a, b) => Number(b.id === visiting) - Number(a.id === visiting));
  return {
    list,
    items: matches.map((m) => ({
      id: m.id,
      label: [m.internalCode, m.label].filter(Boolean).join(" · ").slice(0, 200),
    })),
  };
}

async function targetLabel(step: IntakeStep, actor: ActorContext, target: Target): Promise<string> {
  if (target.kind === "none") return "";
  let project = "";
  if (target.kind === "project") {
    if (!can(actor, "projects.read")) return "";
    const p = await projectOrNull(step, actor, target.projectId);
    if (!p) return "";
    project = `${p.number} · ${p.title}`;
  }
  if (!target.elevatorId || !can(actor, "register.read")) return project.slice(0, 200);
  const [found] = await matchElevators(step.tx, actor, {
    q: "",
    preferIds: [target.elevatorId],
    limit: 1,
  });
  const lift = found ? [found.internalCode, found.label].filter(Boolean).join(" · ") : "";
  return (project && lift ? `${project} · ${lift}` : project || lift).slice(0, 200);
}

/**
 * An installation project's lifts, for "which lift?" (bot v2, ADR-092): the
 * active lifts of the project's building, at most 10. Null when the sender
 * can't read the project or the register.
 */
async function projectLifts(
  step: IntakeStep,
  actor: ActorContext,
  projectId: string,
  pickedLabel: string | null,
): Promise<{ project: { id: string; label: string }; lifts: PickerOptions["items"] } | null> {
  if (!can(actor, "projects.read") || !can(actor, "register.read")) return null;
  const project = await projectOrNull(step, actor, projectId);
  if (!project) return null;
  const page = await listElevators(step.tx, actor, {
    buildingId: project.buildingId,
    status: "active",
    limit: MAX_PROJECT_LIFTS,
  });
  return {
    project: {
      id: project.id,
      label: (pickedLabel ?? `${project.number} · ${project.title}`).slice(0, 200),
    },
    lifts: page.items.map((e) => ({
      id: e.id,
      label: liftLabel({
        internalCode: e.internalCode,
        label: [e.addressLine, e.entrance].filter(Boolean).join(", "),
      }),
    })),
  };
}

/** A project as the sender may read it; null once it is gone. */
async function projectOrNull(step: IntakeStep, actor: ActorContext, projectId: string) {
  try {
    return (await getProject(step.tx, actor, { id: projectId })).project;
  } catch (error) {
    if (error instanceof NotFound) return null;
    throw error;
  }
}

/** The most lifts one "which lift of the project?" question offers (Telegram's picker takes 10). */
const MAX_PROJECT_LIFTS = 10;

/** The project's lifts whose code or label holds a word of the answer (case and accents folded). */
function liftsNamed(items: PickerOptions["items"], words: string): PickerOptions["items"] {
  // A typed ID names its lift only; a number that merely looks like one does not stop the search.
  const codes = liftCodesIn(words);
  const byCode = items.filter((item) =>
    codes.some((code) => item.label.startsWith(`${code} `) || item.label === code),
  );
  if (byCode.length > 0) return byCode;
  const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const said = fold(words)
    .split(/[^\p{L}\p{N}-]+/u)
    .filter((w) => w.length >= 2);
  if (said.length === 0) return [];
  return items.filter((item) => {
    const label = fold(item.label);
    return said.some((w) => label.includes(w));
  });
}

/**
 * The answer to "which lift of the project?" (bot v2, ADR-092): the report's
 * burst and its waiting suggestions take the lift (null: the whole project),
 * and the bot says where it was saved, with the installation buttons.
 */
async function answerLift(
  step: IntakeStep,
  chat: ChatRow,
  conversation: ConversationRow,
  sender: Sender,
  options: PickerOptions,
  item: PickerOptions["items"][number] | null,
  press: { callbackId: string; clearMessageId: number } | null,
): Promise<void> {
  const { tx } = step;
  const project = options.project;
  // The sender's rights now, and only a lift the question offered.
  if (
    !project ||
    !can(sender.actor, "projects.read") ||
    !can(sender.actor, "register.read") ||
    (item && !options.items.some((i) => i.id === item.id))
  ) {
    if (press) {
      await queueMessage(tx, {
        cause: ["cb", press.callbackId],
        tgChatId: chat.tgChatId,
        text: sender.t("notYours"),
        callbackId: press.callbackId,
        toast: true,
      });
    }
    return;
  }
  await closeConversation(tx, chat.id, conversation.tgUserId, step.now);
  const changed = item
    ? await setBurstLift(tx, conversation.rootMessageId, project.id, item.id)
    : [];
  await recordAudit(tx, sender.actor, {
    action: "telegram.message.target",
    entityType: "telegram_message",
    entityId: conversation.rootMessageId,
    after: {
      kind: "project",
      projectId: project.id,
      elevatorId: item?.id ?? null,
      via: "picked",
      messages: changed.length,
    },
  });
  const root = await selectMessage(tx, conversation.rootMessageId);
  let clearMessageId = press?.clearMessageId;
  if (!clearMessageId) {
    clearMessageId = (await retireQuestion(tx, conversation.promptOutboundId)).messageId;
  }
  const target: Target = { kind: "project", projectId: project.id, elevatorId: item?.id ?? null };
  await queueMessage(tx, {
    cause: press ? ["cb", press.callbackId] : ["answered", conversation.promptOutboundId],
    tgChatId: chat.tgChatId,
    text: sender.t("saved", {
      target: (item ? `${project.label} · ${item.label}` : project.label).slice(0, 200),
    }),
    ...keyboardFor(sender, target, conversation.rootMessageId),
    ...(root ? { replyTo: root.tgMessageId } : {}),
    ...(press ? { callbackId: press.callbackId } : {}),
    ...(clearMessageId ? { clearMessageId } : {}),
  });
}

function keyboardOf(options: PickerOptions, t: Translate): InlineKeyboard {
  const rows = options.items.map((item, index) => [
    { text: buttonLabel(item.label), data: encodeChoice({ kind: "option", index }) },
  ]);
  if (options.list === "lifts") {
    return [...rows, [{ text: t("buttonWholeProject"), data: encodeChoice({ kind: "general" }) }]];
  }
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

/** The open question asks for a lift of the register (not a project, nor a project's lift). */
function asksForElevator(conversation: ConversationRow): boolean {
  const parsed = pickerOptionsSchema.safeParse(conversation.options);
  return parsed.success && parsed.data.list === "elevators";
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
    /** The question itself, when the caller words it (else "which lift / project?"). */
    body?: string;
    callbackId?: string;
    clearMessageId?: number;
    replaces?: ConversationRow | undefined;
  },
): Promise<void> {
  const { t } = sender;
  const body =
    question.body ??
    (question.options.list === "lifts"
      ? t("askProjectLift", { project: question.options.project?.label ?? "" })
      : question.options.list === "projects"
        ? t("askProject")
        : question.options.items.length > 0
          ? t("askLift")
          : t("askLiftNoMatch"));
  let clearMessageId = question.clearMessageId;
  let callbackId = question.callbackId;
  if (
    clearMessageId === undefined &&
    question.replaces &&
    !question.replaces.closedAt &&
    question.replaces.promptOutboundId !== causeId(...question.cause)
  ) {
    // A newer question replaces the open one: it leaves the chat (or is never sent).
    const retired = await retireQuestion(step.tx, question.replaces.promptOutboundId);
    clearMessageId = retired.messageId;
    // A press whose answer was withdrawn unsent is answered by this one (its spinner stops).
    callbackId ??= retired.callbackId;
  }
  await queueMessage(step.tx, {
    cause: question.cause,
    tgChatId: chat.tgChatId,
    text: question.lead ? `${question.lead}\n${body}` : body,
    keyboard: keyboardOf(question.options, t),
    ...(question.replyTo ? { replyTo: question.replyTo } : {}),
    ...(callbackId ? { callbackId } : {}),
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
      ? await matchElevators(step.tx, sender.actor, {
          q: text,
          limit: MAX_OPTIONS,
          servicedOn: servicedOn(step, chat),
        })
      : [];
  await dropAnswer(step, chat, message);
  // The bot answers the words where they stay (a group); in a private chat they leave.
  const kept = chat.kind === "private" ? undefined : message.message_id;
  if (matches.length === 0) {
    // "Not found" is the open question now: the next answer takes it away with the earlier
    // "write the address" (Max 2026-12-20: the bot's earlier messages were left behind).
    const retired = await retireQuestion(step.tx, conversation.promptOutboundId);
    await queueMessage(step.tx, {
      cause,
      tgChatId: chat.tgChatId,
      text: sender.t("searchNone"),
      ...(kept ? { replyTo: kept } : {}),
      ...(retired.messageId ? { clearMessageId: retired.messageId } : {}),
    });
    await saveConversation(step.tx, {
      chatId: chat.id,
      tgUserId: sender.link.tgUserId,
      step: "search",
      rootMessageId: conversation.rootMessageId,
      options: conversation.options,
      promptOutboundId: causeId(...cause),
      expiresAt: new Date(step.now.getTime() + QUESTION_MS),
      at: step.now,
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
    ...(kept ? { replyTo: kept } : {}),
    lead: null,
    replaces: conversation,
  });
}

/**
 * In a private chat, the person's typed reply to the bot (the search words, "без лифта") is
 * not kept as a report: it leaves the chat with the question it answered (Max 2026-12-20).
 * A group keeps everyone's messages until the visit's cleanup.
 */
async function dropAnswer(step: IntakeStep, chat: ChatRow, message: TgMessage): Promise<void> {
  if (chat.kind !== "private") return;
  await queueMessage(step.tx, {
    cause: ["drop-answer", message.chat.id, message.message_id],
    tgChatId: chat.tgChatId,
    text: "-",
    toast: true,
    clearMessageId: message.message_id,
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
  const asked = pickerOptionsSchema.safeParse(conversation.options);
  if (asked.success && asked.data.list === "lifts") {
    // A code or sticker answering "which lift of the project?": one of its lifts, else asked again.
    const named = target.kind === "elevator" ? target.elevatorId : null;
    const item = named ? asked.data.items.find((i) => i.id === named) : undefined;
    if (item) {
      await answerLift(step, chat, conversation, sender, asked.data, item, press);
      return;
    }
    const root = await selectMessage(tx, conversation.rootMessageId);
    await ask(step, chat, sender, {
      cause: press ? ["cb", press.callbackId] : ["answered", conversation.promptOutboundId],
      rootMessageId: conversation.rootMessageId,
      options: asked.data,
      replyTo: root?.tgMessageId,
      lead: null,
      replaces: conversation,
    });
    return;
  }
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
  let clearMessageId = press?.clearMessageId;
  if (!clearMessageId) {
    clearMessageId = (await retireQuestion(tx, conversation.promptOutboundId)).messageId;
  }
  const cause = press ? ["cb", press.callbackId] : ["answered", conversation.promptOutboundId];
  if (target.kind === "elevator" && root) {
    // The lift's live card says it was saved; the answered question leaves the chat.
    await joinVisit(step, sender.actor, {
      chat,
      elevatorId: target.elevatorId,
      userId: sender.link.userId,
      messageIds: ready,
    });
    if (press || clearMessageId) {
      await queueMessage(tx, {
        cause,
        tgChatId: chat.tgChatId,
        text: sender.t("saved", { target: press?.label ?? "" }).slice(0, 200),
        toast: true,
        ...(press ? { callbackId: press.callbackId } : {}),
        ...(clearMessageId ? { clearMessageId } : {}),
      });
    }
    return;
  }
  let liftNamed: string | null = null;
  if (
    target.kind === "project" &&
    target.elevatorId === undefined &&
    chat.context === "installation"
  ) {
    // Bot v2 (ADR-092): the project first, then its lift. One lift is taken at once;
    // several are asked; none registered keeps the project alone.
    const project = await projectLifts(step, sender.actor, target.projectId, press?.label ?? null);
    if (project && project.lifts.length > 1) {
      await ask(step, chat, sender, {
        cause,
        rootMessageId: conversation.rootMessageId,
        options: { list: "lifts", items: project.lifts, project: project.project },
        replyTo: root?.tgMessageId,
        lead: null,
        ...(press ? { callbackId: press.callbackId } : {}),
        ...(clearMessageId ? { clearMessageId } : {}),
      });
      return;
    }
    const only = project?.lifts[0];
    if (project && only) {
      await setBurstLift(tx, conversation.rootMessageId, target.projectId, only.id);
      target = { ...target, elevatorId: only.id };
      liftNamed = `${project.project.label} · ${only.label}`.slice(0, 200);
    }
  }
  const label = liftNamed ?? press?.label ?? (await targetLabel(step, sender.actor, target));
  const text =
    target.kind === "none" ? sender.t("savedGeneral") : sender.t("saved", { target: label });
  await queueMessage(tx, {
    cause,
    tgChatId: chat.tgChatId,
    text,
    ...keyboardFor(sender, target, conversation.rootMessageId),
    ...(root ? { replyTo: root.tgMessageId } : {}),
    ...(press ? { callbackId: press.callbackId } : {}),
    ...(clearMessageId ? { clearMessageId } : {}),
  });
}

/** The lift of the sender's open visit in this chat, when their last report was on it and recent. */
async function openVisitOf(
  step: IntakeStep,
  chat: ChatRow,
  tgUserId: number,
  sentAt: Date,
): Promise<string | null> {
  const previous = await selectLastMessage(step.tx, chat.id, tgUserId);
  if (!previous?.visitId || previous.sentAt.getTime() < sentAt.getTime() - VISIT_FOLLOW_MS) {
    return null;
  }
  const visit = await selectVisit(step.tx, previous.visitId);
  if (!visit || visit.closedAt || visit.day !== todayInChisinau(step.now)) return null;
  return visit.elevatorId;
}

/** How many lifts near a shared location the bot offers. */
const MAX_NEAR = 5;

/**
 * A shared location (Max 2026-12-14): the lifts whose building pins are
 * near it, as "which lift?" buttons; with an open question it answers that
 * question's report. The location itself is kept as a report message
 * (without the coordinates), so the photos and words after it join it.
 */
async function locationReport(
  step: IntakeStep,
  chat: ChatRow,
  sender: Sender,
  message: TgMessage,
  open: ConversationRow | undefined,
  sentAt: Date,
): Promise<IntakeOutcome> {
  const { tx } = step;
  const where = message.location!;
  const live =
    open && !open.closedAt && open.expiresAt > step.now && open.step !== "detail"
      ? open
      : undefined;
  const id = newId(step.now);
  const inserted = await insertMessage(tx, {
    id,
    chatId: chat.id,
    tgMessageId: message.message_id,
    tgUserId: sender.link.tgUserId,
    userId: sender.link.userId,
    mediaGroupId: null,
    kind: "location",
    text: null,
    sentAt,
    burstRootId: live ? live.rootMessageId : null,
    target: null,
    via: null,
  });
  if (!inserted) return "ignored";
  await recordAudit(tx, sender.actor, {
    action: "telegram.message.receive",
    entityType: "telegram_message",
    entityId: id,
    after: { chatId: chat.id, kind: "location", burstRootId: live?.rootMessageId ?? null },
  });
  const near = can(sender.actor, "register.read")
    ? await findElevatorsNear(tx, sender.actor, {
        lat: where.latitude,
        lon: where.longitude,
        accuracyM: where.horizontal_accuracy ?? null,
        limit: MAX_NEAR,
        servicedOn: servicedOn(step, chat),
      })
    : [];
  await ask(step, chat, sender, {
    cause: ["ask", message.chat.id, message.message_id],
    rootMessageId: live?.rootMessageId ?? id,
    options: { list: "elevators", items: near.map((m) => ({ id: m.id, label: liftLabel(m) })) },
    replyTo: message.message_id,
    lead: null,
    body: near.length > 0 ? sender.t("askLiftNear") : sender.t("nearNone"),
    replaces: open,
  });
  return "accepted";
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

async function wordsReady(tx: DbExecutor, messageId: string): Promise<void> {
  await emit(tx, null, {
    type: WORDS_READY,
    aggregateType: "telegram_message",
    aggregateId: messageId,
    payload: { messageId },
  });
}

/** Whether a lift's label ("<code> · <address>, <entrance>") has the house number said. */
function hasHouse(options: PickerOptions, house: string): boolean {
  const escaped = house.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`(^|[^\\p{N}])${escaped}(?![\\p{N}])`, "u");
  // The address alone: after the code, before the trailing ", <entrance>".
  const addressOf = (label: string) =>
    label
      .split(" · ")
      .slice(1)
      .join(" · ")
      .replace(/, [^,]*$/, "");
  return options.items.some((item) => pattern.test(addressOf(item.label)));
}

/**
 * Whether the bot answers a report's words (`replyToWords`), checked before
 * the paid model call too: "answer" its open "which lift?" question, "ask"
 * it for a report that is a burst's first message, else "skip" (the report
 * has its lift, continues a burst, the sender is flooding, or a newer
 * report's question is already open).
 */
export async function replyKind(
  tx: DbExecutor,
  row: MessageRow,
  conversation: ConversationRow | undefined,
  now: Date,
): Promise<"answer" | "ask" | "skip"> {
  if (row.status !== "awaiting_target" || !row.userId) return "skip";
  const open = conversation && conversation.expiresAt > now ? conversation : undefined;
  if (open?.step === "pick" && open.rootMessageId === (row.burstRootId ?? row.id)) return "answer";
  // After Other, only a later voice note answers, never the report's own words.
  if (open?.step === "search" && row.burstRootId && open.rootMessageId === row.burstRootId) {
    return "answer";
  }
  if (row.burstRootId) return "skip";
  if (open && open.rootMessageId !== row.id) {
    const newer = await selectMessage(tx, open.rootMessageId);
    if (newer && newer.sentAt > row.sentAt) return "skip";
  }
  return "ask";
}
