import { recordAudit } from "@/modules/audit";
import { listPermissionHolders } from "@/modules/identity";
import { notifyPermissionHolders } from "@/modules/notifications";
import { systemActor } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";

import { selectChatById } from "../db/chats";
import { selectLiveLinkByUser } from "../db/links";
import {
  closeVisitRow,
  hasUnsettledMedia,
  lockVisit,
  markVisitCleaned,
  selectBotRepliesTo,
  hasUnsentRepliesTo,
  selectOpenVisitsUpTo,
  selectVisitMessages,
  selectVisitsToClean,
} from "../db/visits";
import { botText, linkLocale } from "../engine/texts";
import { telegramRecipient } from "./notices";
import { queueMessage } from "./outbound";
import { VISIT_CLOSED } from "./visit-events";
import { refreshCard, visitCardFacts } from "./visits";

/** Maintenance visits still open at this hour, Chisinau time, close themselves (bot v2). */
export const AUTO_CLOSE_HOUR = 20;
/** Who hears of it: whoever confirms stops (the Head Of Servicing). */
const HEAD_PERMISSION = "servicing.idle.confirm" as const;
const BATCH = 100;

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
 * At 20:00 Chisinau every visit of the day still open closes as `auto` (bot
 * v2, ADR-091, Max 2026-12-17): the card says so, the model reads its extra
 * status like any close, and the Head Of Servicing gets a bell and a private
 * Telegram message "visit on {lift} closed automatically: the technician gave
 * no reason". Worker sweep, every minute; answers how many it closed.
 */
export async function sweepAutoClose(db: Db, deps: { now?: () => Date } = {}): Promise<number> {
  const at = (deps.now ?? (() => new Date()))();
  const today = todayInChisinau(at);
  // Today's visits from 20:00; an earlier day's at once (the worker was down at 20:00).
  const upTo = chisinauHour(at) >= AUTO_CLOSE_HOUR ? today : previousDay(today);
  const open = await selectOpenVisitsUpTo(db, upTo, BATCH);
  let closed = 0;
  for (const row of open) {
    if (!openedBeforeCutoff(row)) continue;
    const done = await db.transaction(async (tx) => {
      const visitRow = await lockVisit(tx, row.id);
      if (!visitRow || visitRow.closedAt || visitRow.day > upTo) return false;
      const requestId = newId(at);
      // Only what the notices need: who confirms stops, and telling them.
      const bot = systemActor("worker:telegram.auto-close", [HEAD_PERMISSION], { requestId });
      await closeVisitRow(tx, visitRow.id, { at, by: null, reason: "auto" });
      await recordAudit(tx, bot, {
        action: "telegram.visit.close",
        entityType: "telegram_visit",
        entityId: visitRow.id,
        before: { closedAt: null },
        after: { closedAt: at.toISOString(), reason: "auto" },
      });
      await emit(tx, bot, {
        type: VISIT_CLOSED,
        aggregateType: "telegram_visit",
        aggregateId: visitRow.id,
        payload: { visitId: visitRow.id },
      });
      const chat = await selectChatById(tx, visitRow.chatId);
      if (chat) await refreshCard(tx, visitRow.id, chat);
      // Only maintenance visits are the Head Of Servicing's (an installation one closes quietly).
      if (chat?.context !== "maintenance") return true;
      const { facts } = await visitCardFacts(tx, visitRow, requestId);
      const lift = facts.lift.slice(0, 255) || "?";
      await notifyPermissionHolders(tx, bot, {
        template: "telegram.visit.auto_closed",
        data: { lift },
      });
      const heads = await listPermissionHolders(tx, bot, { permission: HEAD_PERMISSION });
      for (const userId of heads) {
        // At 20:00 by design, so no quiet hours or limit; the person's Field service
        // switch for Telegram still applies (ADR-097).
        const recipient = await telegramRecipient(tx, {
          userId,
          category: "field",
          permission: HEAD_PERMISSION,
          job: "telegram.auto-close",
          requestId,
          now: at,
        });
        if (typeof recipient === "string") continue;
        await queueMessage(tx, {
          cause: ["visit-auto-close", visitRow.id, userId],
          tgChatId: recipient.tgChatId,
          text: botText(recipient.locale)("visitAutoClosed", { lift }),
        });
      }
      return true;
    });
    if (done) closed += 1;
  }
  return closed;
}

/**
 * A visit opened after 20:00 (a technician working late) is not closed by the
 * evening sweep: it ends with its day the next morning (`day_end`).
 */
function openedBeforeCutoff(row: { day: string; openedAt: Date }): boolean {
  return todayInChisinau(row.openedAt) !== row.day || chisinauHour(row.openedAt) < AUTO_CLOSE_HOUR;
}

function previousDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** A closed visit's chat is cleaned this long after the close (late replies, a quick reopen). */
export const CLEAN_AFTER_MS = 10 * 60_000;
/** Telegram lets a bot delete messages up to 48 hours old; a margin for the queue. */
const DELETABLE_MS = 47 * 3_600_000;
/** A message naming a colleague (a task given by @mention) stays in the chat. */
const MENTION = /(^|\s)@[A-Za-z0-9_]{4,}/;

/**
 * After a visit closes, the group keeps only its card (bot v2, ADR-091, Max
 * 2026-12-17): the visit's reports and the bot's answers to them are deleted
 * from the chat ten minutes after the close, once every file of the visit is
 * stored in the CRM (or refused) and every bot reply sent. Only messages
 * under 48 hours (Telegram's limit); in a group only where the bot is an
 * admin that may delete messages (the groups page warns otherwise), in a
 * private chat always (Max 2026-12-20); a message giving a task by @mention
 * stays. Everything stays in
 * the CRM. Worker sweep, every minute; answers how many visits it cleaned.
 */
export async function sweepVisitChats(db: Db, deps: { now?: () => Date } = {}): Promise<number> {
  const at = (deps.now ?? (() => new Date()))();
  const due = await selectVisitsToClean(db, {
    closedSince: new Date(at.getTime() - DELETABLE_MS),
    closedBefore: new Date(at.getTime() - CLEAN_AFTER_MS),
    limit: BATCH,
  });
  let cleaned = 0;
  for (const row of due) {
    const done = await db.transaction(async (tx) => {
      const visitRow = await lockVisit(tx, row.id);
      if (!visitRow?.closedAt || visitRow.chatCleanedAt) return false;
      const messages = await selectVisitMessages(tx, [visitRow.id]);
      // Files still on their way: the next sweep looks again.
      if (
        await hasUnsettledMedia(
          tx,
          messages.map((m) => m.id),
        )
      )
        return false;
      const chat = await selectChatById(tx, visitRow.chatId);
      // Housekeeping of the bot's own schedule: no business change in itself.
      if (!chat) {
        await markVisitCleaned(tx, visitRow.id, at);
        return false;
      }
      // A private chat is cleaned too (Max 2026-12-20): a bot may delete there without rights.
      // In a group, not (yet) an admin that may delete: tried again each minute under 48 hours.
      if (chat.kind !== "private" && chat.botMember !== "admin") return false;
      const since = at.getTime() - DELETABLE_MS;
      const reports = messages.filter(
        (m) => m.chatId === chat.id && m.sentAt.getTime() > since && !MENTION.test(m.text ?? ""),
      );
      // A reply still on its way: the next sweep deletes it too.
      if (
        await hasUnsentRepliesTo(
          tx,
          chat.tgChatId,
          reports.map((m) => m.tgMessageId),
        )
      ) {
        return false;
      }
      await markVisitCleaned(tx, visitRow.id, at);
      const replies = await selectBotRepliesTo(
        tx,
        chat.tgChatId,
        reports.map((m) => m.tgMessageId),
      );
      const ids = [
        ...reports.map((m) => m.tgMessageId),
        ...replies.filter((r) => r.sentAt.getTime() > since).map((r) => r.tgMessageId),
      ];
      if (ids.length === 0) return false;
      for (const tgMessageId of new Set(ids)) {
        // A toast with no press only takes the message away (the delete path of `sendOutbound`).
        await queueMessage(tx, {
          cause: ["visit-clean", visitRow.id, tgMessageId],
          tgChatId: chat.tgChatId,
          text: "-",
          toast: true,
          clearMessageId: tgMessageId,
        });
      }
      await recordAudit(tx, systemActor("worker:telegram.clean", [], { requestId: newId(at) }), {
        action: "telegram.visit.clean",
        entityType: "telegram_visit",
        entityId: visitRow.id,
        after: { deleted: ids.length },
      });
      return true;
    });
    if (done) cleaned += 1;
  }
  return cleaned;
}
