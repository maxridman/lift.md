import { removeServiceLogEntry } from "@/modules/servicing";
import { loggedEntryOf } from "./status";
import { recordAudit } from "@/modules/audit";
import { type ActorContext, can } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";

import type { ChatRow } from "../db/chats";
import type { LinkRow } from "../db/links";
import { lockConversation, saveConversation } from "../db/messages";
import { lockSuggestion, updateSuggestion } from "../db/review";
import { selectLatestInVisit, selectVisit } from "../db/visits";
import { ACTION_PERMISSION, stopReasonOf } from "../engine/actions";
import { renderCard } from "../engine/card";
import { causeId } from "../engine/ids";
import { QUESTION_MS } from "../engine/target";
import type { InlineKeyboard } from "../ports";
import type { TgUpdate } from "../schemas";
import { queueMessage } from "./outbound";
import { type IntakeStep, type Sender, senderOf } from "./sender";
import { cardKeyboard, cardTexts, refreshCard, type VisitCardItem, visitCardFacts } from "./visits";

/**
 * The lift card /problems opens in the private chat (Max 2026-12-14: "При
 * нажатии на кнопку карточка должна открыться чтобы манипулировать
 * дальше"). It is the visit's card, drawn for the person who pressed: the
 * items are numbered, each of their own items still waiting for the office
 * gets ✏️ (change) and 🗑 (withdraw), and the lift's quick actions work from
 * here on their latest report in the group. After each change the bot posts
 * the card again and removes the old one, so the newest card is at the
 * bottom; the group's live card is redrawn as well.
 */
type Callback = NonNullable<TgUpdate["callback_query"]>;

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** An item's button data: `ie:<suggestion id>` (change) or `iw:<suggestion id>` (withdraw). */
export function encodeItemPress(how: "edit" | "withdraw", suggestionId: string): string {
  return `${how === "edit" ? "ie" : "iw"}:${suggestionId}`;
}

export function decodeItemPress(
  data: string | undefined,
): { how: "edit" | "withdraw"; suggestionId: string } | null {
  const match = new RegExp(`^(ie|iw):(${UUID})$`).exec(data ?? "");
  if (!match) return null;
  return { how: match[1] === "ie" ? "edit" : "withdraw", suggestionId: match[2]! };
}

export function isItemData(data: string | undefined): boolean {
  return /^i[ew]:/.test(data ?? "");
}

/** The quick action that asks again for an item of this kind (its new words replace it). */
const EDIT_ACTION: Partial<Record<string, "stopped" | "halted" | "part">> = {
  idle_start: "stopped",
  idle_halt: "halted",
  part: "part",
};
const ASK = { stopped: "askStopped", halted: "askHalted", part: "askPart" } as const;

/** Item rows on one card at most (the newest items; a keyboard stays short enough to use). */
const MAX_ITEM_ROWS = 8;

/**
 * Posts the lift card in `chat` (the presser's private chat). `clearMessageId`
 * is the older copy that goes away; `note` replaces the hint (an older visit).
 */
export async function showLiftCard(
  step: IntakeStep,
  sender: Sender,
  viewerTgId: number,
  chat: Pick<ChatRow, "tgChatId">,
  visitId: string,
  opts: {
    cause: readonly (string | number)[];
    callbackId?: string;
    clearMessageId?: number;
    note?: string;
  },
): Promise<void> {
  const { tx } = step;
  const visitRow = await selectVisit(tx, visitId);
  if (!visitRow) return;
  const { facts, items } = await visitCardFacts(tx, visitRow, step.requestId);
  const text = renderCard(facts, cardTexts(sender.t), { numbered: true });
  const live = !visitRow.closedAt && visitRow.day === todayInChisinau(step.now);
  let keyboard: InlineKeyboard | undefined;
  if (live && can(sender.actor, ACTION_PERMISSION.elevator)) {
    const own = await selectLatestInVisit(tx, visitRow.id, viewerTgId);
    keyboard = [
      ...itemRows(sender, items, viewerTgId),
      ...(own ? cardKeyboard(sender.t, visitRow.id) : []),
    ];
  }
  await queueMessage(tx, {
    cause: opts.cause,
    tgChatId: chat.tgChatId,
    text: [text, "", opts.note ?? sender.t("liftCardHint")].join("\n"),
    ...(keyboard && keyboard.length > 0 ? { keyboard } : {}),
    ...(opts.callbackId ? { callbackId: opts.callbackId } : {}),
    ...(opts.clearMessageId ? { clearMessageId: opts.clearMessageId } : {}),
  });
}

/**
 * ✏️ N for the viewer's own items still waiting for the office (bot v2, Max
 * 2026-12-17: "Убрать корзину, оставить ✏️"; a withdraw press from an older
 * card still works).
 */
function itemRows(sender: Sender, items: readonly VisitCardItem[], viewerTgId: number) {
  const rows: { text: string; data: string }[][] = [];
  items.forEach((item, i) => {
    if (item.status !== "pending" || item.tgUserId !== viewerTgId) return;
    if (!EDIT_ACTION[item.kind]) return;
    const n = String(i + 1);
    rows.push([
      { text: sender.t("buttonEditItem", { n }), data: encodeItemPress("edit", item.suggestionId) },
    ]);
  });
  return rows.slice(-MAX_ITEM_ROWS);
}

/**
 * An item that leaves the office's queue because its own sender withdrew or
 * changed it, or pressed a button that says the same: status superseded,
 * audited. The caller holds its lock.
 */
export async function retireItem(
  step: IntakeStep,
  actor: ActorContext,
  item: { id: string; version: number; appliedRef?: string | null; elevatorId?: string | null },
  how: "withdraw" | "edit" | "button",
): Promise<void> {
  // A note already written into the history leaves it with the item (bot v2, ADR-091).
  const entryId = loggedEntryOf(item.appliedRef ?? null);
  if (entryId && item.elevatorId) {
    await removeServiceLogEntry(
      step.tx,
      actor,
      { entryId, elevatorId: item.elevatorId, reason: `telegram: ${how}` },
      {
        now: () => step.now,
      },
    );
  }
  await updateSuggestion(step.tx, item.id, {
    // Superseded is not an office decision: decided_at stays empty (suggestion_decided_ck).
    status: "superseded",
    version: item.version + 1,
  });
  await recordAudit(step.tx, actor, {
    action: how === "withdraw" ? "telegram.suggestion.withdraw" : "telegram.suggestion.supersede",
    entityType: "telegram_suggestion",
    entityId: item.id,
    before: { status: "pending" },
    after: { status: "superseded", by: how },
  });
}

/**
 * ✏️ or 🗑 on a lift card: only in the private chat, only the item's own
 * sender, only while the office has not decided it and the visit is today's
 * and open, with the card buttons' own permission.
 */
export async function answerItemPress(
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
  const decoded = decodeItemPress(callback.data);
  const open = await lockConversation(tx, chat.id, callback.from.id);
  const found =
    decoded && chat.kind === "private" ? await lockSuggestion(tx, decoded.suggestionId) : undefined;
  const visitId = found?.message.visitId ?? null;
  const visitRow = visitId ? await selectVisit(tx, visitId) : undefined;
  if (
    !decoded ||
    !found ||
    !visitRow ||
    found.message.tgUserId !== callback.from.id ||
    found.chat.status !== "approved" ||
    found.message.elevatorId === null ||
    !can(sender.actor, ACTION_PERMISSION.elevator)
  ) {
    await toast(sender.t("notYours"));
    return "button_refused";
  }
  const again = () =>
    showLiftCard(step, sender, callback.from.id, chat, visitRow.id, {
      cause: ["cb", callback.id, "card"],
      ...(callback.message ? { clearMessageId: callback.message.message_id } : {}),
    });
  if (visitRow.closedAt || visitRow.day !== todayInChisinau(step.now)) {
    await toast(sender.t("visitAlreadyClosed"));
    return "button_refused";
  }
  if (found.suggestion.status !== "pending") {
    await toast(sender.t("itemDecided"));
    await again();
    return "button_refused";
  }
  if (decoded.how === "withdraw") {
    await retireItem(step, sender.actor, found.suggestion, "withdraw");
    await toast(sender.t("itemWithdrawn"));
    await refreshCard(tx, visitRow.id);
    await again();
    return "action";
  }
  const shownKind =
    found.suggestion.kind === "idle_start" &&
    stopReasonOf(found.suggestion.proposal) !== "breakdown"
      ? "idle_halt"
      : found.suggestion.kind;
  const action = EDIT_ACTION[shownKind];
  if (!action) {
    await toast(sender.t("itemNoEdit"));
    return "button_refused";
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
    text: sender.t(ASK[action]),
    callbackId: callback.id,
  });
  await saveConversation(tx, {
    chatId: chat.id,
    tgUserId: callback.from.id,
    step: "detail",
    rootMessageId: found.message.id,
    options: { action, at: step.now.toISOString(), replaces: found.suggestion.id },
    promptOutboundId: causeId(...cause),
    expiresAt: new Date(step.now.getTime() + QUESTION_MS),
    at: step.now,
  });
  return "action";
}
