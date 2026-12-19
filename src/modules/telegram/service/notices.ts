import { createTranslator } from "next-intl";
import { sql } from "drizzle-orm";
import { z } from "zod";

import { actorOnBehalfOf } from "@/modules/identity";
import {
  categoryOf,
  DEFAULT_DELIVERY,
  type DeliverySettings,
  describeNotice,
  getMyTelegramDelivery,
  type NoticeCategory,
  NOTIFICATION_PERMISSIONS,
  type NoticeTranslate,
} from "@/modules/notifications";
import { type ActorContext, can, type PermissionCode } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { markProcessed } from "@/platform/outbox";

import en from "../../../../messages/en.json" with { type: "json" };
import ro from "../../../../messages/ro.json" with { type: "json" };
import ru from "../../../../messages/ru.json" with { type: "json" };
import { selectLiveLinkByUser } from "../db/links";
import {
  countSentSince,
  deleteOldNotices,
  insertNotice,
  lockDueHeld,
  markSummarized,
  type NoticeRow,
  selectFoldedToSummarize,
  setNoticeState,
} from "../db/notices";
import { causeId } from "../engine/ids";
import { BURST_WINDOW_MS, fitsBurst, quietUntil } from "../engine/quiet";
import { type BotLocale, botText, linkLocale } from "../engine/texts";
import type { InlineKeyboard } from "../ports";
import { queueMessage } from "./outbound";

/**
 * CRM notices in a person's private chat (ADR-097, Max 2026-12-19): every
 * bell notice, in the person's language and with an Open in CRM button, and
 * the task messages of ADR-089, all under the person's own settings: the
 * kind's Telegram switch, quiet hours and the burst limit.
 */
export const BELL_NOTICE_SUBSCRIBER = "telegram.bell-notice";

/** Templates that already have their own Telegram message, with buttons (ADR-089, ADR-091). */
const OWN_MESSAGE = new Set([
  "tasks.task.assigned",
  "tasks.task.reminder",
  "telegram.visit.auto_closed",
]);

const MESSAGES = { ro, ru, en } as const;
const DAY_MS = 86_400_000;
/** A burst is over when nothing was folded for this long; then one "N more" message goes out. */
const SETTLE_MS = 60_000;
const KEEP_DAYS = 30;
const SWEEP_BATCH = 200;

/** What the person allows in Telegram, with their rights as they are now. */
export interface Recipient {
  actor: ActorContext;
  tgChatId: number;
  locale: BotLocale;
  delivery: DeliverySettings;
}

/**
 * The person as a Telegram recipient of one kind of notice, or why not:
 * not linked, deactivated, without `permission`, or the kind switched off.
 */
export async function telegramRecipient(
  tx: DbExecutor,
  input: {
    userId: string;
    category: NoticeCategory;
    permission: PermissionCode;
    job: string;
    requestId: string;
    now: Date;
  },
): Promise<Recipient | "unlinked" | "no_access" | "switched_off"> {
  const link = await selectLiveLinkByUser(tx, input.userId);
  if (!link) return "unlinked";
  const actor = await actorOnBehalfOf(tx, {
    userId: input.userId,
    job: input.job,
    requestId: input.requestId,
    now: input.now,
  });
  if (!actor || !can(actor, input.permission)) return "no_access";
  const { telegram, ...delivery } = can(actor, "identity.self.manage")
    ? await getMyTelegramDelivery(tx, actor, input.category)
    : { telegram: true, ...DEFAULT_DELIVERY };
  if (!telegram) return "switched_off";
  return { actor, tgChatId: link.tgUserId, locale: linkLocale(link), delivery };
}

/**
 * Sends a notice now, holds it for the end of the person's quiet hours, or
 * folds it into a later "N more" message when the burst limit is reached.
 * The same cause is handled once. Call it in the deciding transaction.
 */
export async function deliverNotice(
  tx: DbExecutor,
  input: {
    cause: readonly (string | number)[];
    userId: string;
    recipient: Recipient;
    text: string;
    keyboard?: InlineKeyboard;
    /** The right the notice needs, checked again if it is held overnight. */
    permission: PermissionCode;
    now: Date;
  },
): Promise<"sent" | "held" | "folded" | "duplicate"> {
  const { recipient, now } = input;
  // One decision at a time per person, so two notices can't both take the last place.
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext('telegram.notice'), hashtext(${input.userId}))`,
  );
  const id = causeId(...input.cause);
  const until = quietUntil(recipient.delivery, now);
  const state = until
    ? "held"
    : fitsBurst(
          recipient.delivery.burstLimit,
          await countSentSince(tx, input.userId, new Date(now.getTime() - BURST_WINDOW_MS)),
        )
      ? "sent"
      : "folded";
  const inserted = await insertNotice(tx, {
    id,
    userId: input.userId,
    tgChatId: recipient.tgChatId,
    text: input.text,
    ...(input.keyboard ? { keyboard: input.keyboard } : {}),
    permission: input.permission,
    state,
    sendAfter: until,
    at: now,
  });
  if (!inserted) return "duplicate";
  if (state === "sent") {
    await queueMessage(tx, {
      cause: input.cause,
      tgChatId: recipient.tgChatId,
      text: input.text,
      ...(input.keyboard ? { keyboard: input.keyboard } : {}),
    });
  }
  return state;
}

const bellEvent = z.object({
  eventId: z.uuid(),
  payload: z.object({
    userId: z.uuid(),
    template: z.string().regex(/^[a-z_]+(\.[a-z_]+)+$/),
    data: z.record(z.string(), z.union([z.string(), z.number()])),
    notificationId: z.uuid().nullable(),
  }),
});

/**
 * `telegram.bell-notice` (ADR-097): a bell notice into the person's private
 * chat, with the bell's own words and an Open in CRM button.
 */
export async function sendBellNotice(
  db: Db,
  deps: { appUrl?: string; now?: () => Date },
  job: unknown,
): Promise<
  | "sent"
  | "held"
  | "folded"
  | "duplicate"
  | "own_message"
  | "unlinked"
  | "no_access"
  | "switched_off"
  | "invalid"
> {
  const parsed = bellEvent.safeParse(job);
  if (!parsed.success) return "invalid";
  const { eventId, payload } = parsed.data;
  if (OWN_MESSAGE.has(payload.template)) return "own_message";
  const category = categoryOf(payload.template);
  if (!category) return "invalid";
  const permission =
    NOTIFICATION_PERMISSIONS[payload.template as keyof typeof NOTIFICATION_PERMISSIONS];
  const now = (deps.now ?? (() => new Date()))();
  return db.transaction(async (tx) => {
    if (!(await markProcessed(tx, BELL_NOTICE_SUBSCRIBER, eventId))) return "duplicate" as const;
    const recipient = await telegramRecipient(tx, {
      userId: payload.userId,
      category,
      permission,
      job: BELL_NOTICE_SUBSCRIBER,
      requestId: eventId,
      now,
    });
    if (typeof recipient === "string") return recipient;
    const { text, keyboard } = renderBellNotice(
      payload.template,
      payload.data,
      recipient.locale,
      deps.appUrl,
    );
    return deliverNotice(tx, {
      cause: ["bell", eventId],
      userId: payload.userId,
      recipient,
      text,
      ...(keyboard ? { keyboard } : {}),
      permission,
      now,
    });
  });
}

/** The bell's words for Telegram, and the Open in CRM button (https only; otherwise the link in the text). */
export function renderBellNotice(
  template: string,
  data: Readonly<Record<string, string | number>>,
  locale: BotLocale,
  appUrl: string | undefined,
): { text: string; keyboard?: InlineKeyboard } {
  const t = createTranslator({
    locale,
    messages: MESSAGES[locale],
    namespace: "notifications.templates",
  }) as unknown as NoticeTranslate;
  const notice = describeNotice(template, data, t, locale);
  const lines = [`🔔 ${notice.title}`, ...(notice.body ? [notice.body] : [])];
  const url = crmUrl(appUrl, locale, notice.href);
  if (!url) return { text: lines.join("\n") };
  if (!url.startsWith("https://")) return { text: [...lines, url].join("\n") };
  return { text: lines.join("\n"), keyboard: [[{ text: botText(locale)("noticeOpen"), url }]] };
}

function crmUrl(
  appUrl: string | undefined,
  locale: BotLocale,
  href: string | undefined,
): string | undefined {
  if (!appUrl) return undefined;
  const origin = appUrl.replace(/\/+$/, "");
  return `${origin}/${locale}${href ?? ""}`;
}

/**
 * Every minute (worker): sends held notices whose quiet hours are over
 * (through the person's limit again), one "N more" message per finished
 * burst, and deletes settled notices after 30 days.
 */
export async function sweepNotices(
  db: Db,
  deps: { appUrl?: string; now?: () => Date } = {},
): Promise<{ released: number; summaries: number; deleted: number }> {
  const now = (deps.now ?? (() => new Date()))();
  const released = await db.transaction(async (tx) => {
    const due = await lockDueHeld(tx, now, SWEEP_BATCH);
    for (const row of due) await release(tx, row, now);
    return due.length;
  });
  const settled = await db.transaction((tx) =>
    selectFoldedToSummarize(tx, new Date(now.getTime() - SETTLE_MS)),
  );
  let summaries = 0;
  for (const person of settled) {
    const sent = await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext('telegram.notice'), hashtext(${person.userId}))`,
      );
      const count = await markSummarized(tx, person.userId, now);
      if (count === 0) return false;
      const link = await selectLiveLinkByUser(tx, person.userId);
      if (!link) return false;
      const locale = linkLocale(link);
      const url = crmUrl(deps.appUrl, locale, undefined);
      const text = botText(locale)("noticeMore", { count });
      await queueMessage(tx, {
        cause: ["bell-more", person.userId, newId(now)],
        tgChatId: link.tgUserId,
        text: url && !url.startsWith("https://") ? `${text}\n${url}` : text,
        ...(url?.startsWith("https://")
          ? { keyboard: [[{ text: botText(locale)("noticeOpen"), url }]] }
          : {}),
      });
      return true;
    });
    if (sent) summaries += 1;
  }
  const deleted = await db.transaction((tx) =>
    deleteOldNotices(tx, new Date(now.getTime() - KEEP_DAYS * DAY_MS)),
  );
  return { released, summaries, deleted };
}

/** A held notice whose quiet hours ended: sent, folded, or held again if the person changed their hours. */
async function release(tx: DbExecutor, row: NoticeRow, now: Date): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext('telegram.notice'), hashtext(${row.userId}))`,
  );
  const link = await selectLiveLinkByUser(tx, row.userId);
  if (!link) {
    await setNoticeState(tx, row.id, "dropped", now);
    return;
  }
  const actor = await actorOnBehalfOf(tx, {
    userId: row.userId,
    job: "telegram.notice-release",
    requestId: row.id,
    now,
  });
  // Rights as they are now: someone deactivated or no longer allowed overnight hears nothing.
  if (!actor || (row.permission && !can(actor, row.permission as PermissionCode))) {
    await setNoticeState(tx, row.id, "dropped", now);
    return;
  }
  // Quiet hours and the limit are the person's, whatever the kind of notice.
  const delivery = can(actor, "identity.self.manage")
    ? await getMyTelegramDelivery(tx, actor, "tasks")
    : { telegram: true, ...DEFAULT_DELIVERY };
  const until = quietUntil(delivery, now);
  if (until) {
    await setNoticeState(tx, row.id, "held", now, until);
    return;
  }
  const sent = await countSentSince(tx, row.userId, new Date(now.getTime() - BURST_WINDOW_MS));
  if (!fitsBurst(delivery.burstLimit, sent)) {
    await setNoticeState(tx, row.id, "folded", now);
    return;
  }
  await setNoticeState(tx, row.id, "sent", now);
  await queueMessage(tx, {
    cause: ["notice-release", row.id],
    tgChatId: link.tgUserId,
    text: row.text,
    ...(row.keyboard ? { keyboard: row.keyboard } : {}),
  });
}
