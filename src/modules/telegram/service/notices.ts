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
  NOTICE_CATEGORIES,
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
  type NoticeRow,
  selectFoldedPeople,
  setNoticeState,
  settleFolded,
} from "../db/notices";
import { causeId } from "../engine/ids";
import { BURST_WINDOW_MS, fitsBurst, quietUntil } from "../engine/quiet";
import { type BotLocale, botText, linkLocale } from "../engine/texts";
import type { InlineKeyboard } from "../ports";
import { meetingAnswerRow } from "./meeting-press";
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
const DELETE_BATCH = 1000;
/** Telegram takes at most 4096 characters; one value of a notice at most this many. */
const MAX_TEXT = 4096;
const MAX_VALUE = 200;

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
  const { telegram, ...delivery } = await deliverySettings(tx, actor, input.category);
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
    /** The right the notice needs and its kind, checked again if it is held overnight. */
    permission: PermissionCode;
    category: NoticeCategory;
    now: Date;
  },
): Promise<"sent" | "held" | "folded" | "duplicate"> {
  const { recipient, now } = input;
  await lockPerson(tx, input.userId);
  const text = input.text.slice(0, MAX_TEXT);
  const id = causeId(...input.cause);
  // In quiet hours a notice waits for their end, or goes at once without sound (Max 2026-12-19).
  const quiet = quietUntil(recipient.delivery, now);
  const until = quiet && recipient.delivery.quietMode === "hold" ? quiet : null;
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
    text,
    ...(input.keyboard ? { keyboard: input.keyboard } : {}),
    permission: input.permission,
    category: input.category,
    state,
    sendAfter: until,
    at: now,
  });
  if (!inserted) return "duplicate";
  if (state === "sent") {
    await queueMessage(tx, {
      cause: input.cause,
      tgChatId: recipient.tgChatId,
      text,
      ...(input.keyboard ? { keyboard: input.keyboard } : {}),
      ...(quiet ? { silent: true } : {}),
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
      category,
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
  const capped = Object.fromEntries(
    Object.entries(data).map(([k, v]) => [k, typeof v === "string" ? v.slice(0, MAX_VALUE) : v]),
  );
  const notice = describeNotice(template, capped, t, locale);
  const lines = [`🔔 ${notice.title}`, ...(notice.body ? [notice.body] : [])];
  const url = crmUrl(appUrl, locale, notice.href);
  const https = url?.startsWith("https://") ?? false;
  const answer = answerRow(template, data, locale);
  const rows: InlineKeyboard = [
    ...(answer ? [answer] : []),
    ...(url && https ? [[{ text: botText(locale)("noticeOpen"), url }]] : []),
  ];
  const text = (url && !https ? [...lines, url] : lines).join("\n");
  return rows.length > 0 ? { text, keyboard: rows } : { text };
}

/** Invites and changes to a meeting are answered from Telegram too (ADR-099). */
const ANSWERABLE = new Set(["tasks.meeting.invited", "tasks.meeting.changed"]);
const MEETING_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function answerRow(
  template: string,
  data: Readonly<Record<string, string | number>>,
  locale: BotLocale,
): InlineKeyboard[number] | null {
  const id = data.meetingId;
  if (!ANSWERABLE.has(template) || typeof id !== "string" || !MEETING_ID.test(id)) return null;
  return meetingAnswerRow(locale, id);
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
 * (through the person's settings and limit again), one "N more" message per
 * finished burst, and deletes settled notices after 30 days.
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
  const quietSince = new Date(now.getTime() - SETTLE_MS);
  let summaries = 0;
  for (const userId of await selectFoldedPeople(db, quietSince)) {
    if (await db.transaction((tx) => summarize(tx, userId, quietSince, now, deps.appUrl))) {
      summaries += 1;
    }
  }
  const deleted = await deleteOldNotices(
    db,
    new Date(now.getTime() - KEEP_DAYS * DAY_MS),
    DELETE_BATCH,
  );
  return { released, summaries, deleted };
}

/**
 * One "N more notifications in the CRM" message for a finished burst, under
 * the person's lock. Someone deactivated or unlinked since gets nothing (the
 * folded notices are dropped); in quiet hours it goes without sound, or waits for a later sweep when the person holds notices.
 */
async function summarize(
  tx: DbExecutor,
  userId: string,
  quietSince: Date,
  now: Date,
  appUrl: string | undefined,
): Promise<boolean> {
  await lockPerson(tx, userId);
  const link = await selectLiveLinkByUser(tx, userId);
  const actor = link
    ? await actorOnBehalfOf(tx, { userId, job: "telegram.notice-more", requestId: newId(now), now })
    : null;
  if (!link || !actor) {
    await settleFolded(tx, userId, quietSince, "dropped", now);
    return false;
  }
  const delivery = await deliverySettings(tx, actor, "tasks");
  const quiet = quietUntil(delivery, now);
  if (quiet && delivery.quietMode === "hold") return false;
  const count = await settleFolded(tx, userId, quietSince, "summarized", now);
  if (count === 0) return false;
  const locale = linkLocale(link);
  const url = crmUrl(appUrl, locale, undefined);
  const text = botText(locale)("noticeMore", { count });
  const https = url?.startsWith("https://") ?? false;
  await queueMessage(tx, {
    cause: ["bell-more", userId, now.toISOString()],
    tgChatId: link.tgUserId,
    text: url && !https ? `${text}\n${url}` : text,
    ...(url && https ? { keyboard: [[{ text: botText(locale)("noticeOpen"), url }]] } : {}),
    ...(quiet ? { silent: true } : {}),
  });
  return true;
}

/** The person's Telegram settings for a kind; defaults for someone who can't keep settings. */
async function deliverySettings(
  tx: DbExecutor,
  actor: ActorContext,
  category: NoticeCategory,
): Promise<DeliverySettings & { telegram: boolean }> {
  return can(actor, "identity.self.manage")
    ? getMyTelegramDelivery(tx, actor, category)
    : { telegram: true, ...DEFAULT_DELIVERY };
}

/** One decision at a time per person, so two notices can't both take the last place. */
async function lockPerson(tx: DbExecutor, userId: string): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext('telegram.notice'), hashtext(${userId}))`,
  );
}

/**
 * A held notice whose quiet hours ended: sent, folded, held again if the
 * person changed their hours, or dropped if they were unlinked, deactivated,
 * lost the right or switched its kind off in Telegram since.
 */
async function release(tx: DbExecutor, row: NoticeRow, now: Date): Promise<void> {
  await lockPerson(tx, row.userId);
  const link = await selectLiveLinkByUser(tx, row.userId);
  const actor = link
    ? await actorOnBehalfOf(tx, {
        userId: row.userId,
        job: "telegram.notice-release",
        requestId: row.id,
        now,
      })
    : null;
  const category = NOTICE_CATEGORIES.find((c) => c === row.category);
  if (!link || !actor || !category || !can(actor, row.permission as PermissionCode)) {
    await setNoticeState(tx, row.id, "dropped", now);
    return;
  }
  const delivery = await deliverySettings(tx, actor, category);
  if (!delivery.telegram) {
    await setNoticeState(tx, row.id, "dropped", now);
    return;
  }
  const quiet = quietUntil(delivery, now);
  if (quiet && delivery.quietMode === "hold") {
    await setNoticeState(tx, row.id, "held", now, quiet);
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
    ...(quiet ? { silent: true } : {}),
  });
}
