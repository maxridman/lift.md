import { recordAudit } from "@/modules/audit";
import { matchElevators } from "@/modules/register";
import { getOpenIdlePeriod } from "@/modules/servicing";
import { type ActorContext, systemActor } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import type { DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";

import { type ChatRow, selectChatById } from "../db/chats";
import { selectLiveLinkByTg } from "../db/links";
import { insertOutbound } from "../db/outbound";
import {
  bumpCardVersion,
  closeVisitRow,
  countVisitPhotos,
  insertVisit,
  lockMessages,
  lockOpenVisit,
  selectLatestInVisit,
  selectVisit,
  selectVisitMessages,
  selectVisitSuggestions,
  setMessagesVisit,
  touchVisit,
  type VisitRow,
} from "../db/visits";
import { actionsFor, encodeAction } from "../engine/actions";
import { type CardItem, type CardItemStatus, renderCard } from "../engine/card";
import { causeId } from "../engine/ids";
import { linkLocale, botText } from "../engine/texts";
import type { InlineKeyboard } from "../ports";
import { OUTBOUND_QUEUED } from "./outbound";
import type { Translate } from "./sender";

/**
 * Visits and their live cards (Max 2026-12-14, ADR-063 amendment). Every
 * report on a lift in a chat on one Chisinau day joins the same visit: the
 * office sees one query, and the chat one card that the bot rewrites after
 * each report, button and office decision instead of posting a new reply. A
 * visit ends with the card's Close visit button, or with the day.
 */
/** Close visit's callback data ("v:<visit id>", 38 bytes). */
export function encodeCloseVisit(visitId: string): string {
  return `v:${visitId}`;
}

export function decodeCloseVisit(data: string | undefined): string | null {
  const match = /^v:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(
    data ?? "",
  );
  return match ? match[1]! : null;
}

export function isCloseVisitData(data: string | undefined): boolean {
  return (data ?? "").startsWith("v:");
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
  await setMessagesVisit(tx, input.messageIds, open);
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
): Promise<void> {
  await closeVisitRow(step.tx, visitRow.id, { at: step.now, by, reason: "button" });
  await recordAudit(step.tx, actor, {
    action: "telegram.visit.close",
    entityType: "telegram_visit",
    entityId: visitRow.id,
    before: { closedAt: null },
    after: { closedAt: step.now.toISOString(), reason: "button" },
  });
  await refreshCard(step.tx, visitRow.id, chat);
}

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

const ITEM_STATUS: Record<string, CardItemStatus | undefined> = {
  pending: "pending",
  confirmed: "confirmed",
  rejected: "rejected",
};

function detailOf(kind: string, proposal: unknown): string | null {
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

const KIND_KEY = {
  idle_start: "kindIdleStart",
  idle_end: "kindIdleEnd",
  part: "kindPart",
  visit: "kindVisit",
  progress: "kindProgress",
  media: "kindMedia",
  other: "kindOther",
} as const;

/**
 * The card's text and buttons, drawn from the visit as it is now, in the
 * language of the person who opened it. Reads the lift's label and open
 * stop as the bot (register and servicing read only, for this text alone).
 */
export async function drawCard(
  tx: DbExecutor,
  visitRow: VisitRow,
  requestId: string,
): Promise<{ text: string; keyboard: InlineKeyboard | undefined }> {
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
  const first = messages[0];
  const link = first ? await selectLiveLinkByTg(tx, first.tgUserId) : undefined;
  const t = botText(linkLocale(link));
  const items: CardItem[] = suggestions.flatMap((s) => {
    const status = ITEM_STATUS[s.status];
    return status
      ? [
          {
            kind: s.kind,
            detail: detailOf(s.kind, s.proposal),
            status,
            rejectReason: s.rejectReason,
          },
        ]
      : [];
  });
  const text = renderCard(
    {
      lift: found ? [found.internalCode, found.label].filter(Boolean).join(" · ") : "—",
      stop: stop ? { from: stop.from, status: stop.status } : null,
      items,
      photos,
      updatedAt: visitRow.lastReportAt,
      closedAt: visitRow.closedAt,
    },
    cardTexts(t),
  );
  if (visitRow.closedAt) return { text, keyboard: undefined };
  const latest = await selectLatestInVisit(tx, visitRow.id);
  return { text, keyboard: latest ? cardKeyboard(t, latest.id, visitRow.id) : undefined };
}

function cardTexts(t: Translate) {
  return {
    stopped: (from: string) => t("cardStopped", { from }),
    stoppedConfirmed: (from: string) => t("cardStoppedConfirmed", { from }),
    inService: t("cardInService"),
    kind: (kind: string) => t(KIND_KEY[kind as keyof typeof KIND_KEY] ?? "kindOther"),
    pending: t("cardPending"),
    confirmed: t("cardConfirmed"),
    rejected: (reason: string) => t("cardRejected", { reason }),
    photos: (n: number) => t("cardPhotos", { n }),
    updated: (time: string) => t("cardUpdated", { time }),
    closed: (time: string) => t("cardClosed", { time }),
  };
}

const ACTION_LABEL = {
  visit: "actionVisit",
  stopped: "actionStopped",
  back: "actionBack",
  part: "actionPart",
  progress: "actionProgress",
  materials: "actionMaterials",
} as const;

/** The lift's quick actions two a row (on the latest report), then Close visit. */
function cardKeyboard(t: Translate, messageId: string, visitId: string): InlineKeyboard {
  const buttons = actionsFor("elevator").map((action) => ({
    text: t(ACTION_LABEL[action]),
    data: encodeAction(action, messageId),
  }));
  const rows: { text: string; data: string }[][] = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  rows.push([{ text: t("buttonCloseVisit"), data: encodeCloseVisit(visitId) }]);
  return rows;
}
