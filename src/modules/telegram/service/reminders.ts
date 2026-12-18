import { describeElevators } from "@/modules/register";
import { getOpenIdlePeriod, listOpenStops, type OpenStop } from "@/modules/servicing";
import { recordAudit } from "@/modules/audit";
import { type ActorContext, can, systemActor } from "@/platform/actor";
import { addDays, formatDate, todayInChisinau } from "@/platform/dates";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";

import type { ChatRow } from "../db/chats";
import { type LinkRow, selectLiveLinkByUser } from "../db/links";
import {
  hasPendingReturn,
  insertReminder,
  remindersOfStop,
  selectReminder,
  upsertReminderReport,
} from "../db/reminders";
import { ACTION_PERMISSION } from "../engine/actions";
import type { TgUpdate } from "../schemas";
import { addSuggestion } from "./actions";
import { queueMessage } from "./outbound";
import { type IntakeStep, senderOf } from "./sender";

/**
 * Reminders for stops left open (M5 phase 9, ADR-063, F8). Every morning a
 * confirmed stop that began at least a day ago and has no return day yet
 * reminds one person in their private chat: whoever reported the stop (bot
 * v2, Max 2026-12-17), else the lift's first assigned technician with a
 * linked Telegram account.
 * At most one a day and three in all per stop; none while a "back in
 * service" suggestion already waits for review. The button under it becomes
 * a "back in service" suggestion for the office, like a quick action.
 */
export const MAX_REMINDERS = 3;
const PAGE = 200;
const REMINDER_DATA = /^r:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

type Callback = NonNullable<TgUpdate["callback_query"]>;

export function isReminderData(data: string | undefined): boolean {
  return data !== undefined && REMINDER_DATA.test(data);
}

/** Worker job `telegram.idle-reminder` (cron 09:00 Chisinau): the number of reminders queued. */
export async function sendIdleReminders(db: Db, deps: { now?: () => Date } = {}): Promise<number> {
  const now = (deps.now ?? (() => new Date()))();
  const requestId = newId(now);
  const today = todayInChisinau(now);
  const reader = systemActor("worker:telegram.reminders", ["servicing.read"], { requestId });
  const upTo = addDays(today, -1);
  let sent = 0;
  // Every page: stops that can't be reminded (three sent, no linked person) must not hide newer ones.
  for (let after: { from: string; id: string } | null = null; ;) {
    const stops: OpenStop[] = await listOpenStops(db, reader, { upTo, after });
    for (const stop of stops) {
      if (await remindStop(db, reader, stop, { now, today, requestId })) sent += 1;
    }
    const last = stops.at(-1);
    if (!last || stops.length < PAGE) return sent;
    after = { from: last.from, id: last.id };
  }
}

async function remindStop(
  db: Db,
  reader: ActorContext,
  stop: OpenStop,
  at: { now: Date; today: string; requestId: string },
): Promise<boolean> {
  const done = await remindersOfStop(db, stop.id, at.today);
  if (done.today || done.sent >= MAX_REMINDERS) return false;
  if (await hasPendingReturn(db, stop.elevatorId)) return false;
  const step: IntakeStep = { tx: db, now: at.now, requestId: at.requestId };
  const to = await recipient(step, stop);
  if (!to) return false;
  // The lift's code and address, read with the recipient's own permissions.
  const [label] = can(to.sender.actor, "register.read")
    ? await describeElevators(db, to.sender.actor, { ids: [stop.elevatorId] })
    : [];
  const { t } = to.sender;
  return db.transaction(async (tx) => {
    const id = newId(at.now);
    const added = await insertReminder(tx, {
      id,
      idlePeriodId: stop.id,
      day: at.today,
      elevatorId: stop.elevatorId,
      userId: to.link.userId,
      sentAt: at.now,
    });
    if (!added) return false;
    await recordAudit(tx, reader, {
      action: "telegram.reminder.send",
      entityType: "telegram_reminder",
      entityId: id,
      after: {
        idlePeriodId: stop.id,
        elevatorId: stop.elevatorId,
        to: to.link.userId,
        day: at.today,
      },
    });
    await queueMessage(tx, {
      cause: ["reminder", stop.id, at.today],
      // A private chat's id is the person's Telegram id.
      tgChatId: to.link.tgUserId,
      text: t("reminderText", {
        lift: label ? `${label.internalCode}, ${label.address}` : t("reminderYourLift"),
        from: formatDate(stop.from),
      }),
      keyboard: [[{ text: t("actionBack"), data: `r:${id}` }]],
    });
    return true;
  });
}

/** Whoever reported the stop (bot v2), else the first assigned technician who may act on it. */
async function recipient(step: IntakeStep, stop: OpenStop) {
  for (const userId of [...new Set([stop.reportedBy, ...stop.assigneeIds])]) {
    const link = await selectLiveLinkByUser(step.tx, userId);
    if (!link) continue;
    const sender = await senderOf(step, link, {});
    if (sender && can(sender.actor, ACTION_PERMISSION.elevator)) return { link, sender };
  }
  return null;
}

/** A press on a reminder's "Back in service": a suggestion for the office, never the change itself. */
export async function answerReminder(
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
  const id = REMINDER_DATA.exec(callback.data ?? "")?.[1];
  const sent = id ? await selectReminder(tx, id) : undefined;
  const tgMessageId = callback.message?.message_id;
  // Only the person reminded, in their private chat, answers it.
  if (
    !sent ||
    !tgMessageId ||
    chat.kind !== "private" ||
    chat.tgChatId !== link.tgUserId ||
    sent.userId !== link.userId
  ) {
    await toast(sender.t("notYours"));
    return "button_refused";
  }
  if (!can(sender.actor, ACTION_PERMISSION.elevator)) {
    await toast(sender.t("actionNotAllowed"));
    return "button_refused";
  }
  // Back already (the stop was ended or replaced meanwhile): nothing to suggest.
  const open = can(sender.actor, "servicing.read")
    ? await getOpenIdlePeriod(tx, sender.actor, { elevatorId: sent.elevatorId })
    : null;
  if (!open || open.id !== sent.idlePeriodId) {
    await toast(sender.t("reminderStale"));
    return "button_refused";
  }
  const root = await upsertReminderReport(tx, {
    id: newId(step.now),
    chatId: chat.id,
    tgMessageId,
    tgUserId: callback.from.id,
    userId: link.userId,
    kind: "text",
    text: sender.t("reminderReport"),
    sentAt: step.now,
    targetKind: "elevator",
    elevatorId: sent.elevatorId,
    targetVia: "reminder",
    status: "ready",
    // Nothing for the model to read: the button says it all.
    structuredAt: step.now,
  });
  if (
    !root ||
    root.targetVia !== "reminder" ||
    root.userId !== link.userId ||
    root.elevatorId !== sent.elevatorId
  ) {
    await toast(sender.t("actionStale"));
    return "button_refused";
  }
  const added = await addSuggestion(
    step,
    sender,
    root,
    { kind: "elevator", elevatorId: sent.elevatorId },
    "back",
    null,
    step.now,
  );
  await toast(
    sender.t(added === "applied" ? "applied" : added === "added" ? "noted" : "alreadyNoted", {
      action: sender.t("actionBack"),
    }),
  );
  return added === "added" || added === "applied" ? "action" : "button_refused";
}
