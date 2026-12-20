import { systemActor } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { emit } from "@/platform/outbox";

import { causeId } from "../engine/ids";
import {
  insertOutbound,
  lockOutbound,
  markFailed,
  markSent,
  type OutboundRow,
  selectOutbound,
} from "../db/outbound";
import { lockCardSend, selectVisit, setCardSent } from "../db/visits";
import type { InlineKeyboard, TelegramGateway } from "../ports";
import { drawCard } from "./visits";

/**
 * What the bot says (ADR-063). A reply is written in the transaction that
 * decided it, with an id derived from its cause, so a repeated job adds no
 * second reply; `telegram.send` sends each row once. A crash between
 * Telegram's answer and the commit can send a row twice (at least once);
 * nothing else does.
 */
export const OUTBOUND_QUEUED = "telegram.outbound.queued.v1";
export const SEND_SUBSCRIBER = "telegram.send";

export interface QueuedMessage {
  /** What caused the message; the same cause never queues it twice. */
  cause: readonly (string | number)[];
  tgChatId: number;
  text: string;
  replyTo?: number;
  keyboard?: InlineKeyboard;
  /** The button press this answers: its spinner stops before the message is sent. */
  callbackId?: string;
  /** The bot's question that goes away first (it was answered or replaced): deleted, else its buttons. */
  clearMessageId?: number;
  /** Only a toast on the button press (needs callbackId); no chat message. */
  toast?: boolean;
  /** No sound on the phone (a notice in quiet hours). */
  silent?: boolean;
}

/** Queues a message in the caller's transaction; false when its cause was already queued. */
export async function queueMessage(tx: DbExecutor, message: QueuedMessage): Promise<boolean> {
  const id = causeId(...message.cause);
  const inserted = await insertOutbound(tx, {
    id,
    tgChatId: message.tgChatId,
    text: message.text.slice(0, 4096),
    ...(message.replyTo ? { replyTo: message.replyTo } : {}),
    ...(message.keyboard ? { keyboard: message.keyboard } : {}),
    ...(message.callbackId ? { callbackId: message.callbackId } : {}),
    ...(message.clearMessageId ? { clearMessageId: message.clearMessageId } : {}),
    ...(message.toast ? { toast: true } : {}),
    ...(message.silent ? { silent: true } : {}),
  });
  if (inserted) {
    await emit(tx, null, {
      type: OUTBOUND_QUEUED,
      aggregateType: "telegram_outbound",
      aggregateId: id,
      payload: { outboundId: id },
    });
  }
  return inserted;
}

/**
 * The bot's earlier question leaves the chat because it was answered or a
 * newer one replaces it (Max 2026-12-20: questions were left behind when
 * several forwarded messages were answered at once). Answers the Telegram
 * message to delete. A question not sent yet is withdrawn, so it never
 * appears; it hands on what it would itself have done: the message it would
 * have deleted and the button press it would have answered. One being sent
 * right now is deleted by `sendOutbound` as soon as Telegram has it.
 */
export async function retireQuestion(
  tx: DbExecutor,
  outboundId: string,
): Promise<{ messageId?: number; callbackId?: string }> {
  const row = await lockOutbound(tx, outboundId);
  if (!row) return {};
  if (row.sentAt || row.failedAt) return row.tgMessageId ? { messageId: row.tgMessageId } : {};
  // Settled as never sent (a withdrawn row counts as done, like a refused one).
  await markFailed(tx, row.id, new Date());
  return {
    ...(row.clearMessageId ? { messageId: row.clearMessageId } : {}),
    ...(row.callbackId ? { callbackId: row.callbackId } : {}),
  };
}

/**
 * Worker handler for `telegram.outbound.queued.v1` (the message was decided
 * by an authorized change). A transient error (network, 429, 5xx) is thrown
 * for pg-boss to retry; a permanent refusal (blocked, removed, chat gone)
 * marks the row failed and is not retried.
 */
export async function sendOutbound(
  db: Db,
  deps: { gateway: TelegramGateway; now?: () => Date },
  job: { outboundId: string },
): Promise<{ outcome: "sent" | "failed" | "done" }> {
  const now = deps.now ?? (() => new Date());
  const row = await selectOutbound(db, job.outboundId);
  if (!row || row.sentAt || row.failedAt) return { outcome: "done" };
  if (row.visitId) return sendCard(db, deps.gateway, row, now);
  // The press and the old buttons are best effort (a callback can't be answered after about
  // 15 seconds, and a removed message has no buttons): a failure there must not stop or repeat
  // the message itself. A job retry answers and clears again, which is harmless.
  if (row.callbackId) {
    await deps.gateway
      .answerCallback(row.callbackId, row.toast ? row.text.slice(0, 200) : undefined)
      .catch(() => undefined);
  }
  if (row.clearMessageId) {
    // Max 2026-12-14: an answered question leaves the chat (less noise); where Telegram
    // won't delete it (older than 48 hours, no right), only its buttons go.
    const chatId = row.tgChatId;
    const old = row.clearMessageId;
    await deps.gateway
      .deleteMessage(chatId, old)
      .catch(() => deps.gateway.clearKeyboard(chatId, old))
      .catch(() => undefined);
  }
  if (row.toast) {
    await db.transaction(async (tx) => {
      const locked = await lockOutbound(tx, row.id);
      if (locked && !locked.sentAt) await markSent(tx, row.id, null, now());
    });
    return { outcome: "sent" };
  }
  let messageId: number;
  try {
    ({ messageId } = await deps.gateway.sendMessage(row.tgChatId, row.text, {
      ...(row.replyTo ? { replyTo: row.replyTo } : {}),
      ...(row.keyboard ? { keyboard: row.keyboard as InlineKeyboard } : {}),
      ...(row.silent ? { silent: true } : {}),
    }));
  } catch (error) {
    if ((error as { permanent?: unknown }).permanent !== true) throw error;
    await db.transaction(async (tx) => {
      const locked = await lockOutbound(tx, row.id);
      if (locked && !locked.sentAt && !locked.failedAt) await markFailed(tx, row.id, now());
    });
    return { outcome: "failed" };
  }
  const withdrawn = await db.transaction(async (tx) => {
    const locked = await lockOutbound(tx, row.id);
    // Withdrawn while it was on its way (`retireQuestion`): it leaves the chat again.
    if (locked?.failedAt) return true;
    if (locked && !locked.sentAt) await markSent(tx, row.id, messageId, now());
    return false;
  });
  if (withdrawn) {
    await deps.gateway
      .deleteMessage(row.tgChatId, messageId)
      .catch(() => deps.gateway.clearKeyboard(row.tgChatId, messageId))
      .catch(() => undefined);
  }
  return { outcome: "sent" };
}

/**
 * A visit's card: drawn now from the visit as it is, then sent the first
 * time and edited after that. The visit stays locked meanwhile, so two
 * refreshes never post two cards; a refresh older than the latest queued
 * one is skipped (the latest draws everything). A card Telegram no longer
 * lets the bot edit (deleted from the chat) is posted again.
 */
async function sendCard(
  db: Db,
  gateway: TelegramGateway,
  row: OutboundRow,
  now: () => Date,
): Promise<{ outcome: "sent" | "failed" | "done" }> {
  return db.transaction(async (tx) => {
    // One send per visit at a time. An advisory lock, not the visit row, so
    // reports and button presses on the visit don't wait on Telegram.
    await lockCardSend(tx, row.visitId!);
    const visit = await selectVisit(tx, row.visitId!);
    const locked = await lockOutbound(tx, row.id);
    if (!locked || locked.sentAt || locked.failedAt) return { outcome: "done" as const };
    if (!visit || (row.cardVersion ?? 0) < visit.cardVersion) {
      await markSent(tx, row.id, null, now());
      return { outcome: "done" as const };
    }
    const { text, keyboard } = await drawCard(tx, visit, `card:${row.id}`, now());
    let messageId = visit.cardTgMessageId;
    try {
      if (messageId) {
        const existing = messageId;
        await gateway
          .editMessage(row.tgChatId, existing, text, keyboard)
          .catch((error: unknown) => {
            // Only a card that is gone is posted again; other refusals fail the row.
            if ((error as { gone?: unknown }).gone !== true) throw error;
            messageId = null;
          });
      }
      if (!messageId) {
        ({ messageId } = await gateway.sendMessage(
          row.tgChatId,
          text,
          keyboard ? { keyboard } : {},
        ));
      }
    } catch (error) {
      if ((error as { permanent?: unknown }).permanent !== true) throw error;
      await markFailed(tx, row.id, now());
      return { outcome: "failed" as const };
    }
    await setCardSent(tx, visit.id, { tgMessageId: messageId, version: row.cardVersion ?? 0 });
    await markSent(tx, row.id, messageId, now());
    return { outcome: "sent" as const };
  });
}

/** The actor of the bot's worker jobs: notifies admins and reads staff names. */
export function botActor(requestId: string, onBehalfOf?: string) {
  return systemActor("worker:telegram", ["telegram.chats.manage", "identity.self.manage"], {
    requestId,
    ...(onBehalfOf ? { onBehalfOf } : {}),
  });
}
