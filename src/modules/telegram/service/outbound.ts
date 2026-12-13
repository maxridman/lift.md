import { systemActor } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { emit } from "@/platform/outbox";

import { causeId } from "../engine/ids";
import { insertOutbound, lockOutbound, markFailed, markSent, selectOutbound } from "../db/outbound";
import type { InlineKeyboard, TelegramGateway } from "../ports";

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
  /** The bot's question whose buttons go away first (it was answered or replaced). */
  clearMessageId?: number;
  /** Only a toast on the button press (needs callbackId); no chat message. */
  toast?: boolean;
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
  // The press and the old buttons are best effort (a callback can't be answered after about
  // 15 seconds, and a removed message has no buttons): a failure there must not stop or repeat
  // the message itself. A job retry answers and clears again, which is harmless.
  if (row.callbackId) {
    await deps.gateway
      .answerCallback(row.callbackId, row.toast ? row.text.slice(0, 200) : undefined)
      .catch(() => undefined);
  }
  if (row.clearMessageId) {
    await deps.gateway.clearKeyboard(row.tgChatId, row.clearMessageId).catch(() => undefined);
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
    }));
  } catch (error) {
    if ((error as { permanent?: unknown }).permanent !== true) throw error;
    await db.transaction(async (tx) => {
      const locked = await lockOutbound(tx, row.id);
      if (locked && !locked.sentAt && !locked.failedAt) await markFailed(tx, row.id, now());
    });
    return { outcome: "failed" };
  }
  await db.transaction(async (tx) => {
    const locked = await lockOutbound(tx, row.id);
    if (locked && !locked.sentAt) await markSent(tx, row.id, messageId, now());
  });
  return { outcome: "sent" };
}

/** The actor of the bot's worker jobs: notifies admins and reads staff names. */
export function botActor(requestId: string, onBehalfOf?: string) {
  return systemActor("worker:telegram", ["telegram.chats.manage", "identity.self.manage"], {
    requestId,
    ...(onBehalfOf ? { onBehalfOf } : {}),
  });
}
