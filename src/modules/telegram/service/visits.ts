import { visitStatusOf } from "../engine/visit-status";
import { VISIT_CLOSED } from "./visit-events";
import { recordAudit } from "@/modules/audit";
import { matchElevators } from "@/modules/register";
import { getOpenIdlePeriod, type IdleReason, idleReasonKind } from "@/modules/servicing";
import { linkTelegramTasks } from "@/modules/tasks";
import { type ActorContext, can, systemActor } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";

import { type ChatRow, selectChatById } from "../db/chats";
import { selectLiveLinkByTg, selectLiveLinkByUser } from "../db/links";
import { insertOutbound, selectExistingOutboundIds } from "../db/outbound";
import {
  bumpCardVersion,
  closeVisitRow,
  countVisitPhotos,
  CLOSE_REASONS,
  CLOSE_STATES,
  type CloseReason,
  type CloseState,
  insertVisit,
  lockMessages,
  lockOpenVisit,
  lockVisit,
  markVisitReminded,
  reopenVisitRow,
  selectLatestInVisit,
  selectVisit,
  selectVisitMessages,
  hasSenderInVisit,
  selectVisitSuggestions,
  selectVisitsToRemind,
  selectWordlessVisits,
  setMessagesVisit,
  touchVisit,
  type VisitRow,
} from "../db/visits";
import { actionsFor, encodeAction, type QuickAction, stopReasonOf } from "../engine/actions";
import {
  type CardFacts,
  type CardItem,
  type CardItemStatus,
  chisinauTime,
  renderCard,
} from "../engine/card";
import { causeId } from "../engine/ids";
import { linkLocale, botText, wordsLocale } from "../engine/texts";
import type { InlineKeyboard } from "../ports";
import { botActor, OUTBOUND_QUEUED, queueMessage } from "./outbound";
import type { Translate } from "./sender";

/**
 * Visits and their live cards (Max 2026-12-14, ADR-063 amendment). Every
 * report on a lift in a chat on one Chisinau day joins the same visit: the
 * office sees one query, and the chat one card that the bot rewrites after
 * each report, button and office decision instead of posting a new reply. A
 * visit ends with the card's Close visit button, or with the day.
 */
/**
 * Close visit's callback data (bot v2, ADR-091): "v:<visit id>" asks the
 * lift's state; "vi:" (in service) or "vs:" (out of service) sets it and asks
 * whether parts are needed; "vYi:", "vNi:", "vYs:", "vNs:" answer that (40
 * bytes at most). ADR-088's reasons ("vd:", "vn:", "vw:", "vo:") from older
 * cards and reminders still close the visit.
 */
export function encodeCloseVisit(
  visitId: string,
  reason?: (typeof CLOSE_REASONS)[number] | CloseState,
  parts?: boolean,
): string {
  const code = reason ? REASON_CODE[reason] : "";
  return `v${parts === undefined ? "" : parts ? "Y" : "N"}${code}:${visitId}`;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const REASON_CODE = {
  done: "d",
  needs_parts: "n",
  will_return: "w",
  other: "o",
  in_service: "i",
  out_of_service: "s",
} as const;
const BY_REASON_CODE = new Map(
  Object.entries(REASON_CODE).map(
    ([reason, code]) =>
      [code as string, reason as (typeof CLOSE_REASONS)[number] | CloseState] as const,
  ),
);

export function decodeCloseVisit(data: string | undefined): {
  visitId: string;
  reason: (typeof CLOSE_REASONS)[number] | CloseState | null;
  /** The answer to "parts needed?" (only with a state). */
  parts: boolean | null;
} | null {
  const match = new RegExp(`^v(?:([YN])([is])|([dnwois])?):(${UUID})$`).exec(data ?? "");
  if (!match) return null;
  const code = match[2] ?? match[3];
  return {
    visitId: match[4]!,
    reason: code ? BY_REASON_CODE.get(code)! : null,
    parts: match[1] ? match[1] === "Y" : null,
  };
}

export function isCloseVisitData(data: string | undefined): boolean {
  return /^v(?:[YN][is]|[dnwois])?:/.test(data ?? "");
}

const REASON_LABEL = {
  done: "closeReasonDone",
  needs_parts: "closeReasonParts",
  will_return: "closeReasonReturn",
  other: "closeReasonOther",
  in_service: "closeStateInService",
  out_of_service: "closeStateOutOfService",
  rescue: "actionRescue",
} as const satisfies Record<CloseReason, Parameters<Translate>[0]>;

/** "Is the elevator working?": 🟢 Working or 🔴 Not working (bot v2). */
export function closeReasonKeyboard(t: Translate, visitId: string): InlineKeyboard {
  return [
    CLOSE_STATES.map((state) => ({
      text: t(REASON_LABEL[state]),
      data: encodeCloseVisit(visitId, state),
    })),
  ];
}

/** "Are parts needed?" after the state: Yes or No. */
export function partsKeyboard(t: Translate, visitId: string, state: CloseState): InlineKeyboard {
  return [
    [
      { text: t("buttonYes"), data: encodeCloseVisit(visitId, state, true) },
      { text: t("buttonNo"), data: encodeCloseVisit(visitId, state, false) },
    ],
  ];
}

/** Reopen visit's callback data ("vr:<visit id>", 39 bytes), on a card closed today. */
export function encodeReopenVisit(visitId: string): string {
  return `vr:${visitId}`;
}

export function decodeReopenVisit(data: string | undefined): string | null {
  const match = new RegExp(`^vr:(${UUID})$`).exec(data ?? "");
  return match ? match[1]! : null;
}

export function isReopenVisitData(data: string | undefined): boolean {
  return (data ?? "").startsWith("vr:");
}

/** A visit closed with its button today can open again (not one the day or 20:00 ended). */
export function canReopen(visitRow: VisitRow, now: Date): boolean {
  return (
    visitRow.closedAt !== null &&
    // A technician's close (or a rescue read from the words) can be undone; the day's end can't.
    visitRow.closeReason !== null &&
    visitRow.closeReason !== "day_end" &&
    visitRow.closeReason !== "auto" &&
    visitRow.day === todayInChisinau(now)
  );
}

/**
 * Puts lift reports into the chat's open visit on that lift, opening one
 * (and closing yesterday's) as needed, and queues a card refresh. The caller
 * holds the transaction that gave the reports their lift.
 */
export async function joinVisit(
  step: { tx: DbExecutor; now: Date },
  actor: ActorContext,
  input: { chat: ChatRow; elevatorId: string; userId: string; messageIds: readonly string[] },
): Promise<VisitRow | undefined> {
  const { tx, now } = step;
  if (input.messageIds.length === 0) return undefined;
  const today = todayInChisinau(now);
  await lockMessages(tx, input.messageIds);
  let open = await lockOpenVisit(tx, input.chat.id, input.elevatorId);
  if (open && open.day !== today) {
    // Yesterday's visit ends with its day: its card loses its buttons.
    await closeVisitRow(tx, open.id, { at: now, by: null, reason: "day_end" });
    await recordAudit(tx, actor, {
      action: "telegram.visit.close",
      entityType: "telegram_visit",
      entityId: open.id,
      before: { closedAt: null },
      after: { closedAt: now.toISOString(), reason: "day_end" },
    });
    await refreshCard(tx, open.id, input.chat);
    open = undefined;
  }
  if (!open) {
    open =
      (await insertVisit(tx, {
        id: newId(now),
        chatId: input.chat.id,
        elevatorId: input.elevatorId,
        day: today,
        openedBy: input.userId,
        at: now,
      })) ?? (await lockOpenVisit(tx, input.chat.id, input.elevatorId));
    if (!open) return undefined;
    await recordAudit(tx, actor, {
      action: "telegram.visit.open",
      entityType: "telegram_visit",
      entityId: open.id,
      after: { chatId: input.chat.id, elevatorId: input.elevatorId, day: today },
    });
  }
  // Each reporter's first report in a visit is a check on that elevator: it puts a Visited
  // entry into their maintenance roster (CRM revision 2 T3, ADR-089; the roster decides
  // whether they are on the team).
  const firstOfSender = !(await hasSenderInVisit(tx, open.id, input.userId));
  await setMessagesVisit(tx, input.messageIds, open);
  if (firstOfSender) {
    await emit(tx, actor, {
      type: VISIT_REPORTED,
      aggregateType: "telegram_visit",
      aggregateId: open.id,
      payload: {
        entryId: input.messageIds[0]!,
        elevatorId: input.elevatorId,
        authorId: input.userId,
        occurredAt: now.toISOString(),
      },
    });
  }
  // A task given by @mention in one of these reports now names the lift too.
  if (can(actor, "tasks.work")) {
    await linkTelegramTasks(tx, actor, {
      messageIds: input.messageIds,
      elevatorId: input.elevatorId,
    });
  }
  await touchVisit(tx, open.id, now);
  await refreshCard(tx, open.id, input.chat);
  return open;
}

/** Ends a visit (Close visit); the card shows it closed and loses its buttons. */
export async function endVisit(
  step: { tx: DbExecutor; now: Date },
  actor: ActorContext,
  visitRow: VisitRow,
  chat: ChatRow,
  by: string,
  reason: CloseReason,
): Promise<void> {
  await closeVisitRow(step.tx, visitRow.id, { at: step.now, by, reason });
  await recordAudit(step.tx, actor, {
    action: "telegram.visit.close",
    entityType: "telegram_visit",
    entityId: visitRow.id,
    before: { closedAt: null },
    after: { closedAt: step.now.toISOString(), reason },
  });
  // A technician's close (bot v2) gets its extra status read by the model.
  if (reason === "in_service" || reason === "out_of_service") {
    await emit(step.tx, actor, {
      type: VISIT_CLOSED,
      aggregateType: "telegram_visit",
      aggregateId: visitRow.id,
      payload: { visitId: visitRow.id },
    });
  }
  await refreshCard(step.tx, visitRow.id, chat);
}

/**
 * Opens a visit closed today again (Max 2026-12-14: "Нужна кнопка открыть
 * визит после закрытия"): its card gets its buttons back. The caller holds
 * the visit's lock and has checked `canReopen`; false (nothing changed) when
 * the chat has another open visit on the lift.
 */
export async function reopenVisit(
  step: { tx: DbExecutor; now: Date },
  actor: ActorContext,
  visitRow: VisitRow,
  chat: ChatRow,
): Promise<boolean> {
  if (!(await reopenVisitRow(step.tx, visitRow.id, step.now))) return false;
  await recordAudit(step.tx, actor, {
    action: "telegram.visit.reopen",
    entityType: "telegram_visit",
    entityId: visitRow.id,
    before: { closedAt: visitRow.closedAt?.toISOString() ?? null },
    after: { closedAt: null },
  });
  await touchVisit(step.tx, visitRow.id, step.now);
  await refreshCard(step.tx, visitRow.id, chat);
  return true;
}

/**
 * A broken part or a fault with no photo yet (Max 2026-12-14: "Если какая
 * либо деталь заявлена сломанной нужно чтобы бот запросил сделать видео или
 * фото данной детали"): the bot asks the report's sender, in reply to the
 * report, once per item. A visit that already has photos or videos is not asked.
 */
export async function askForPhoto(
  tx: DbExecutor,
  report: {
    id: string;
    chatId: string;
    tgMessageId: number;
    tgUserId: number;
    visitId: string | null;
  },
  item: { id: string; kind: string; proposal: unknown },
): Promise<void> {
  if (!report.visitId || !PHOTO_KINDS.has(item.kind)) return;
  // No power or a client's request: nothing broken to photograph or order.
  if (item.kind === "idle_start" && stopReasonOf(item.proposal) !== "breakdown") return;
  if ((await countVisitPhotos(tx, report.visitId)) > 0) return;
  const chat = await selectChatById(tx, report.chatId);
  if (!chat || chat.status !== "approved") return;
  const t = botText(linkLocale(await selectLiveLinkByTg(tx, report.tgUserId)));
  const what = detailOf(item.kind, item.proposal);
  await queueMessage(tx, {
    cause: ["ask-photo", item.id],
    tgChatId: chat.tgChatId,
    replyTo: report.tgMessageId,
    text: what ? t("askPhotoOf", { what: what.slice(0, 120) }) : t("askPhoto"),
  });
}

/** Kinds that name something broken: a fault that stops the lift, a part to order. */
const PHOTO_KINDS = new Set(["idle_start", "part"]);

/**
 * Queues a redraw of a visit's card. The text is drawn when the row is sent
 * (`drawCard`), so the card always shows the visit as it is then; an older
 * refresh still waiting is skipped.
 */
export async function refreshCard(
  tx: DbExecutor,
  visitId: string,
  knownChat?: Pick<ChatRow, "tgChatId" | "status">,
): Promise<void> {
  const version = await bumpCardVersion(tx, visitId);
  if (version === 0) return;
  const chat = knownChat ?? (await chatOfVisit(tx, visitId));
  if (!chat || chat.status !== "approved") return;
  const id = causeId("card", visitId, version);
  const inserted = await insertOutbound(tx, {
    id,
    tgChatId: chat.tgChatId,
    // Drawn at send time; this placeholder is never sent.
    text: "card",
    visitId,
    cardVersion: version,
  });
  if (inserted) {
    await emit(tx, null, {
      type: OUTBOUND_QUEUED,
      aggregateType: "telegram_outbound",
      aggregateId: id,
      payload: { outboundId: id },
    });
  }
}

async function chatOfVisit(tx: DbExecutor, visitId: string) {
  const row = await selectVisit(tx, visitId);
  return row ? selectChatById(tx, row.chatId) : undefined;
}

/**
 * How the chat reads a suggestion: a confirmation by the report's own sender
 * is the technician's stop (or its end) applied at once, so it reads
 * "recorded in the CRM", not "confirmed by the office".
 */
function itemStatus(
  s: { status: string; decidedBy: string | null; messageId: string; appliedRef?: string | null },
  senderOf: ReadonlyMap<string, string>,
): CardItemStatus | undefined {
  // A note already in the history, which the office may still reject (bot v2).
  if (s.status === "pending" && s.appliedRef) return "recorded";
  if (s.status === "pending" || s.status === "rejected") return s.status;
  if (s.status !== "confirmed") return undefined;
  return s.decidedBy && s.decidedBy === senderOf.get(s.messageId) ? "recorded" : "confirmed";
}

export function detailOf(kind: string, proposal: unknown): string | null {
  const p = (proposal ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  if (kind === "part") {
    const name = text(p.part_name) ?? text(p.summary);
    if (!name) return null;
    const quantity = typeof p.quantity === "number" && p.quantity > 0 ? p.quantity : null;
    const unit = text(p.unit);
    return quantity ? `${name} ×${quantity}${unit ? ` ${unit}` : ""}` : name;
  }
  if (kind === "idle_start") return text(p.reason) ?? text(p.summary);
  return text(p.summary);
}

/** The card's own words for each kind (a stop is a fault, "other" a note). */
const KIND_KEY = {
  idle_start: "cardKindStop",
  idle_halt: "cardKindHalt",
  idle_end: "kindIdleEnd",
  part: "kindPart",
  visit: "cardKindVisit",
  progress: "kindProgress",
  media: "kindMedia",
  other: "cardKindNote",
  planned: "cardKindPlanned",
  false_call: "cardKindFalseCall",
  rescue: "cardKindRescue",
  working: "cardKindWorking",
  breakdown: "cardKindBreakdown",
  other_problem: "cardKindOtherProblem",
} as const;

/**
 * How a card names an item: a stop that is not a breakdown reads "stopped, not
 * broken" (Max 2026-12-14); a visit or note made by a CRM revision 2 button
 * (planned maintenance, false call, rescue, still working) reads as that button.
 */
function cardKind(kind: string, proposal: unknown): string {
  if (kind === "idle_start" && stopReasonOf(proposal) !== "breakdown") return "idle_halt";
  const button = (proposal as { button?: unknown } | null)?.button;
  if (kind === "visit" && (button === "planned" || button === "false_call" || button === "rescue"))
    return button;
  if (kind === "other" && button === "working") return "working";
  // A closed visit's extra status (bot v2) reads as its status.
  const status = kind === "visit" ? visitStatusOf(proposal) : null;
  if (status) return status === "planned_maintenance" ? "planned" : status;
  return kind;
}

/** A card item with the suggestion it shows and the report it came from. */
export interface VisitCardItem extends CardItem {
  suggestionId: string;
  messageId: string;
  version: number;
  /** The report's sender, in Telegram. */
  tgUserId: number;
  origin: string;
}

/**
 * What a visit's card shows, gathered now. Reads the lift's label and open
 * stop as the bot (register and servicing read only, for this text alone).
 */
export async function visitCardFacts(tx: DbExecutor, visitRow: VisitRow, requestId: string) {
  const reader = systemActor("worker:telegram.card", ["register.read", "servicing.read"], {
    requestId,
  });
  const messages = await selectVisitMessages(tx, [visitRow.id]);
  const suggestions = await selectVisitSuggestions(tx, visitRow.id);
  const photos = await countVisitPhotos(tx, visitRow.id);
  const stop = await getOpenIdlePeriod(tx, reader, { elevatorId: visitRow.elevatorId });
  const [found] = await matchElevators(tx, reader, {
    q: "",
    preferIds: [visitRow.elevatorId],
    limit: 1,
  });
  // Each report's sender as a CRM user: their own confirmation is a technician's stop.
  const senders = new Map(messages.map((m) => [m.id, m.userId]));
  const tgSenders = new Map(messages.map((m) => [m.id, m.tgUserId]));
  const items: VisitCardItem[] = suggestions.flatMap((s) => {
    const status = itemStatus(s, senders);
    return status
      ? [
          {
            // A stop that is not a breakdown reads "stopped, not broken" (Max 2026-12-14).
            kind: cardKind(s.kind, s.proposal),
            detail: detailOf(s.kind, s.proposal),
            status,
            rejectReason: s.rejectReason,
            suggestionId: s.id,
            messageId: s.messageId,
            version: s.version,
            tgUserId: tgSenders.get(s.messageId) ?? 0,
            origin: s.origin,
          },
        ]
      : [];
  });
  const facts: CardFacts = {
    lift: found ? [found.internalCode, found.label].filter(Boolean).join(" · ") : "—",
    stop: stop
      ? {
          from: stop.from,
          status: stop.status,
          broken: idleReasonKind(stop.reason as IdleReason) !== "other",
        }
      : null,
    items,
    photos,
    updatedAt: visitRow.lastReportAt,
    closedAt: visitRow.closedAt,
    closeReason: visitRow.closeReason,
  };
  const firstSender = messages[0]?.tgUserId;
  // The card speaks the language its opener wrote in (CRM revision 2, T1).
  const spoken = messages
    .filter((m) => m.tgUserId === firstSender && !m.answersQuestion && m.text)
    .map((m) => wordsLocale(m.text!))
    .find((l) => l !== null);
  return { facts, items, firstSender, wordsLocale: spoken ?? null };
}

/**
 * The card's text and buttons, drawn from the visit as it is now, in the
 * language of the person who opened it.
 */
export async function drawCard(
  tx: DbExecutor,
  visitRow: VisitRow,
  requestId: string,
  now: Date,
): Promise<{ text: string; keyboard: InlineKeyboard | undefined }> {
  const { facts, firstSender, wordsLocale: spoken } = await visitCardFacts(tx, visitRow, requestId);
  const link = firstSender !== undefined ? await selectLiveLinkByTg(tx, firstSender) : undefined;
  const t = botText(spoken ?? linkLocale(link));
  const text = renderCard(facts, cardTexts(t));
  if (visitRow.closedAt) {
    const keyboard = canReopen(visitRow, now)
      ? [[{ text: t("buttonReopenVisit"), data: encodeReopenVisit(visitRow.id) }]]
      : undefined;
    return { text, keyboard };
  }
  const latest = await selectLatestInVisit(tx, visitRow.id);
  return { text, keyboard: latest ? cardKeyboard(t, visitRow.id) : undefined };
}

export function cardTexts(t: Translate) {
  return {
    stopped: (from: string) => t("cardStopped", { from }),
    stoppedConfirmed: (from: string) => t("cardStoppedConfirmed", { from }),
    stoppedOther: (from: string) => t("cardStoppedOther", { from }),
    stoppedOtherConfirmed: (from: string) => t("cardStoppedOtherConfirmed", { from }),
    inService: t("cardInService"),
    kind: (kind: string) => t(KIND_KEY[kind as keyof typeof KIND_KEY] ?? "kindOther"),
    pending: t("cardPending"),
    recorded: t("cardRecorded"),
    confirmed: t("cardConfirmed"),
    rejected: (reason: string) => t("cardRejected", { reason }),
    photos: (n: number) => t("cardPhotos", { n }),
    updated: (time: string) => t("cardUpdated", { time }),
    closed: (time: string, reason?: string | null) =>
      reason === "auto"
        ? t("cardClosedReason", { time, reason: t("closedAuto") })
        : reason && reason in REASON_LABEL
          ? t("cardClosedReason", {
              time,
              reason: t(REASON_LABEL[reason as CloseReason]).replace(
                /^\p{Extended_Pictographic}\uFE0F?\s*/u,
                "",
              ),
            })
          : t("cardClosed", { time }),
  };
}

/** Each quick action's button label (shared by the card and the press answers). */
export const ACTION_LABEL = {
  visit: "actionVisit",
  stopped: "actionStopped",
  halted: "actionHalted",
  back: "actionBack",
  part: "actionPart",
  progress: "actionProgress",
  problem: "actionProblem",
  materials: "actionMaterials",
  breakdown: "actionBreakdown",
  planned: "actionPlanned",
  false_call: "actionFalseCall",
  other_problem: "actionOtherProblem",
  working: "actionWorking",
  rescue: "actionRescue",
} as const satisfies Record<QuickAction, Parameters<Translate>[0]>;

/**
 * The card's only button (bot v2, Max 2026-12-17: "Убрать раздел кнопок
 * быстрых действий"): Close visit. Stops, parts and notes come from the words.
 */
export function cardKeyboard(t: Translate, visitId: string): InlineKeyboard {
  return [[{ text: t("buttonCloseVisit"), data: encodeCloseVisit(visitId) }]];
}

/**
 * A technician reported on an elevator in Telegram (CRM revision 2 T3,
 * ADR-089), once per person and visit: the roster marks their day Visited.
 * Payload {entryId (the first report), elevatorId, authorId, occurredAt},
 * the shape of servicing's visit-recorded event.
 */
export const VISIT_REPORTED = "telegram.visit.reported.v1";

/**
 * The sweep's safety net: a photo or video the intake could not ask about at
 * once (bot v2 asks at once, Max 2026-12-17: "спрашивать сразу").
 */
const WORDS_WAIT_MS = 60_000;
/** Older pictures are left alone (the sweep missed them; the office sees them anyway). */
const WORDS_WINDOW_MS = 15 * 60_000;

type WordlessVisit = { visitId: string; tgMessageId: number; userId: string };

/**
 * Media needs words (CRM revision 2 T1, Max 2026-12-15): a visit that has
 * only photos or videos gets one question, "what is the problem at <lift>?",
 * in reply to the newest. Asked once per visit (the outbound cause), in the
 * sender's own language. Bot v2 asks as soon as such a photo joins the visit
 * (`askMediaWordsNow`); this sweep catches any left a minute later.
 */
export async function sweepWordlessMedia(db: Db, deps: { now?: () => Date } = {}): Promise<number> {
  const at = (deps.now ?? (() => new Date()))();
  const rows = await selectWordlessVisits(db, {
    sentBefore: new Date(at.getTime() - WORDS_WAIT_MS),
    sentAfter: new Date(at.getTime() - WORDS_WINDOW_MS),
    limit: 200,
  });
  // Visits already asked keep matching for the window: skip them before any work.
  const askedIds = await selectExistingOutboundIds(
    db,
    rows.map((r) => causeId("media-words", r.visitId)),
  );
  let asked = 0;
  for (const row of rows.filter((r) => !askedIds.has(causeId("media-words", r.visitId)))) {
    if (await db.transaction((tx) => askMediaWords(tx, row, at))) asked += 1;
  }
  return asked;
}

/** Asks about a visit's photos right away when the visit has no words yet (bot v2). */
export async function askMediaWordsNow(
  tx: DbExecutor,
  visitId: string,
  at: Date,
): Promise<boolean> {
  const [row] = await selectWordlessVisits(tx, {
    visitId,
    sentBefore: new Date(at.getTime() + 60_000),
    sentAfter: new Date(at.getTime() - WORDS_WINDOW_MS),
    limit: 1,
  });
  return row ? askMediaWords(tx, row, at) : false;
}

async function askMediaWords(tx: DbExecutor, row: WordlessVisit, at: Date): Promise<boolean> {
  const visitRow = await selectVisit(tx, row.visitId);
  const chat = visitRow ? await selectChatById(tx, visitRow.chatId) : undefined;
  const link = await selectLiveLinkByUser(tx, row.userId);
  if (!visitRow || visitRow.closedAt || chat?.status !== "approved" || !link) return false;
  const { facts, wordsLocale: spoken } = await visitCardFacts(tx, visitRow, newId(at));
  return queueMessage(tx, {
    cause: ["media-words", row.visitId],
    tgChatId: chat.tgChatId,
    replyTo: row.tgMessageId,
    text: botText(spoken ?? linkLocale(link))("mediaNeedsWords", { lift: facts.lift }),
  });
}

/** A visit open this long gets its first "still open" reminder, and the next ones this often. */
const REMIND_EVERY_MS = 30 * 60_000;
/** Reminders only in working hours, Chisinau time (Max 2026-12-15: 08:00 to 20:00). */
const REMIND_FROM_HOUR = 8;
const REMIND_UNTIL_HOUR = 20;

function chisinauHour(at: Date): number {
  return Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Chisinau",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(at),
  );
}

/**
 * Visits that stay open (CRM revision 2 T2, Max 2026-12-15): a visit still
 * open 30 minutes after it opened reminds the technician who opened it, in
 * their private chat, every 30 minutes between 08:00 and 20:00 Chisinau
 * time, until they close it with a reason (the buttons come with the
 * reminder). A reminder that can't reach anyone (unlinked, the group no
 * longer approved) is skipped but counted as sent, so it isn't retried every
 * minute. Answers how many were queued.
 */
export async function sweepOpenVisits(db: Db, deps: { now?: () => Date } = {}): Promise<number> {
  const at = (deps.now ?? (() => new Date()))();
  const hour = chisinauHour(at);
  if (hour < REMIND_FROM_HOUR || hour >= REMIND_UNTIL_HOUR) return 0;
  const due = await selectVisitsToRemind(db, {
    openedBefore: new Date(at.getTime() - REMIND_EVERY_MS),
    remindedBefore: new Date(at.getTime() - REMIND_EVERY_MS),
    limit: 100,
  });
  let sent = 0;
  for (const row of due) {
    const queued = await db.transaction(async (tx) => {
      const visitRow = await lockVisit(tx, row.id);
      if (!visitRow || visitRow.closedAt) return false;
      if (visitRow.day !== todayInChisinau(at)) {
        // An earlier day's visit nobody reported on again: it ended with its day.
        await closeVisitRow(tx, visitRow.id, { at, by: null, reason: "day_end" });
        await recordAudit(tx, botActor(newId(at)), {
          action: "telegram.visit.close",
          entityType: "telegram_visit",
          entityId: visitRow.id,
          before: { closedAt: null },
          after: { closedAt: at.toISOString(), reason: "day_end" },
        });
        const chat = await selectChatById(tx, visitRow.chatId);
        if (chat) await refreshCard(tx, visitRow.id, chat);
        return false;
      }
      if (visitRow.remindedAt && visitRow.remindedAt.getTime() > at.getTime() - REMIND_EVERY_MS)
        return false;
      // Housekeeping of the bot's own reminder schedule: no business change, no audit row.
      await markVisitReminded(tx, visitRow.id, at);
      const chat = await selectChatById(tx, visitRow.chatId);
      const link = await selectLiveLinkByUser(tx, visitRow.openedBy);
      if (chat?.status !== "approved" || !link) return false;
      const { facts, wordsLocale: spoken } = await visitCardFacts(tx, visitRow, newId(at));
      const t = botText(spoken ?? linkLocale(link));
      return queueMessage(tx, {
        cause: ["visit-remind", visitRow.id, at.toISOString()],
        tgChatId: link.tgUserId,
        text: t("visitStillOpen", { lift: facts.lift, time: chisinauTime(visitRow.openedAt) }),
        keyboard: closeReasonKeyboard(t, visitRow.id),
      });
    });
    if (queued) sent += 1;
  }
  return sent;
}
