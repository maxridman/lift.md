import { createTranslator } from "next-intl";
import { z } from "zod";

import { actorOnBehalfOf } from "@/modules/identity";
import { type ActorContext, can } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import type { JsonObject } from "@/platform/json";
import { emit, markProcessed } from "@/platform/outbox";

import en from "../../../../messages/en.json" with { type: "json" };
import ro from "../../../../messages/ro.json" with { type: "json" };
import ru from "../../../../messages/ru.json" with { type: "json" };
import { countUnread } from "../db/inbox";
import {
  countPushedSince,
  deleteGoneDevice,
  deleteOldPushNotices,
  deleteUnseenDevices,
  insertPushNotice,
  lockDuePushes,
  lockPerson,
  type PushDeviceRow,
  type PushNoticeRow,
  selectDevice,
  selectDevices,
  selectPushFolded,
  selectPushNotice,
  setPushNoticeState,
  settlePushFolded,
  updateDevice,
} from "../db/push";
import type { NoticeCategory } from "../db/schema";
import { pushEndpointAllowed } from "../engine/push-endpoint";
import { type PushMessage, pushPayload } from "../engine/push-message";
import { BURST_WINDOW_MS, fitsBurst, quietUntil } from "../engine/quiet";
import type { PushGateway } from "../ports";
import { categoryOf } from "./categories";
import { describeNotice, type NoticeTranslate } from "./describe";
import { NOTIFICATION_PERMISSIONS } from "./inbox";
import { DEFAULT_DELIVERY, type DeliverySettings, getMyPushDelivery } from "./settings";

/**
 * Bell notices as pushes on a person's own devices (ADR-119), beside the
 * bell and Telegram and under the same settings: the kind's Push switch,
 * quiet hours and the burst limit, counted apart from Telegram's.
 *
 * `notifications.push` decides once per notice and queues one event per
 * device; `notifications.push-send` sends each, so a dead device never
 * delays or repeats another.
 */
export const PUSH_SUBSCRIBER = "notifications.push";
export const PUSH_SEND_SUBSCRIBER = "notifications.push-send";
/** One push to one device. Row ids only: never the device's address or the notice's words. */
export const PUSH_REQUESTED = "notifications.push.requested.v1";

const MESSAGES = { ro, ru, en } as const;
const DAY_MS = 86_400_000;
/** A burst is over when nothing was folded for this long; then one "N more" push goes out. */
const SETTLE_MS = 60_000;
const KEEP_DAYS = 30;
/** A device that has not opened the CRM for this long stops getting pushes. */
const UNSEEN_DAYS = 60;
const SWEEP_BATCH = 200;
const DELETE_BATCH = 1000;
/** A browser that is closed gets the push if it starts within a day. */
const TTL_SECONDS = 86_400;

type Data = Record<string, string | number>;
interface Deps {
  now?: () => Date;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

const noticeEvent = z.object({
  eventId: z.uuid(),
  payload: z.object({
    userId: z.uuid(),
    template: z.string().regex(/^[a-z_]+(\.[a-z_]+)+$/),
    data: z.record(z.string(), z.union([z.string(), z.number()])),
    notificationId: z.uuid().nullable(),
  }),
});

/** The person's rights as they are now and their push settings for the kind, or why not. */
async function recipient(
  tx: DbExecutor,
  input: { userId: string; template: string; category: NoticeCategory; requestId: string },
  now: Date,
): Promise<DeliverySettings | "no_access" | "switched_off"> {
  const actor = await actorOnBehalfOf(tx, {
    userId: input.userId,
    job: PUSH_SUBSCRIBER,
    requestId: input.requestId,
    now,
  });
  if (!actor || !mayRead(actor, input.template)) return "no_access";
  const { push, ...delivery } = await pushDelivery(tx, actor, input.category);
  return push ? delivery : "switched_off";
}

function mayRead(actor: ActorContext, template: string): boolean {
  return (
    Object.hasOwn(NOTIFICATION_PERMISSIONS, template) &&
    can(actor, NOTIFICATION_PERMISSIONS[template as keyof typeof NOTIFICATION_PERMISSIONS])
  );
}

/** Defaults for someone who can't keep settings. */
async function pushDelivery(tx: DbExecutor, actor: ActorContext, category: NoticeCategory) {
  return can(actor, "identity.self.manage")
    ? getMyPushDelivery(tx, actor, category)
    : { push: true, ...DEFAULT_DELIVERY };
}

/** Send now (maybe without sound), hold until the quiet hours end, or fold into "N more". */
async function decide(
  tx: DbExecutor,
  userId: string,
  delivery: DeliverySettings,
  now: Date,
): Promise<{ state: "sent" | "held" | "folded"; until: Date | null; silent: boolean }> {
  const quiet = quietUntil(delivery, now);
  if (quiet && delivery.quietMode === "hold") return { state: "held", until: quiet, silent: false };
  const sent = await countPushedSince(tx, userId, new Date(now.getTime() - BURST_WINDOW_MS));
  const state = fitsBurst(delivery.burstLimit, sent) ? "sent" : "folded";
  return { state, until: null, silent: quiet !== null };
}

/** `notifications.push`: decides about one bell notice, once per event. */
export async function requestPush(
  db: Db,
  deps: Deps,
  job: unknown,
): Promise<
  "sent" | "held" | "folded" | "duplicate" | "no_device" | "no_access" | "switched_off" | "invalid"
> {
  const parsed = noticeEvent.safeParse(job);
  if (!parsed.success) return "invalid";
  const { eventId, payload } = parsed.data;
  const category = categoryOf(payload.template);
  if (!category) return "invalid";
  const now = clock(deps);
  return db.transaction(async (tx) => {
    if (!(await markProcessed(tx, PUSH_SUBSCRIBER, eventId))) return "duplicate" as const;
    await lockPerson(tx, payload.userId);
    const devices = await selectDevices(tx, payload.userId);
    if (devices.length === 0) return "no_device" as const;
    const delivery = await recipient(
      tx,
      { userId: payload.userId, template: payload.template, category, requestId: eventId },
      now,
    );
    if (typeof delivery === "string") return delivery;
    const { state, until, silent } = await decide(tx, payload.userId, delivery, now);
    const inserted = await insertPushNotice(tx, {
      id: eventId,
      userId: payload.userId,
      notificationId: payload.notificationId,
      category,
      template: payload.template,
      data: payload.data,
      state,
      sendAfter: until,
      createdAt: now,
      updatedAt: now,
    });
    if (!inserted) return "duplicate" as const;
    if (state === "sent") await queue(tx, devices, { kind: "notice", noticeId: eventId, silent });
    return state;
  });
}

async function queue(
  tx: DbExecutor,
  devices: readonly PushDeviceRow[],
  what: JsonObject,
): Promise<void> {
  for (const device of devices) {
    await emit(tx, null, {
      type: PUSH_REQUESTED,
      aggregateType: "push_subscription",
      aggregateId: device.id,
      payload: { ...what, deviceId: device.id },
    });
  }
}

const sendJob = z.object({
  eventId: z.uuid(),
  payload: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("notice"),
      deviceId: z.uuid(),
      noticeId: z.uuid(),
      silent: z.boolean(),
    }),
    z.object({
      kind: z.literal("more"),
      deviceId: z.uuid(),
      userId: z.uuid(),
      count: z.number().int().min(1),
      silent: z.boolean(),
    }),
    z.object({ kind: z.literal("test"), deviceId: z.uuid() }),
  ]),
});
type SendPayload = z.infer<typeof sendJob>["payload"];

/**
 * `notifications.push-send`: one push to one device. A push service that is
 * busy or down throws, so only this device's job runs again. A crash between
 * the service's answer and the commit can send it twice; the same tag then
 * replaces the first on the screen.
 */
export async function sendPush(
  db: Db,
  deps: Deps & { gateway: PushGateway; appUrl: string },
  job: unknown,
): Promise<
  | { outcome: "sent" | "gone" | "duplicate" | "no_device" | "no_access" | "invalid" }
  | { outcome: "refused"; status: number }
> {
  const parsed = sendJob.safeParse(job);
  if (!parsed.success) return { outcome: "invalid" };
  const { eventId, payload } = parsed.data;
  const now = clock(deps);
  return db.transaction(async (tx) => {
    if (!(await markProcessed(tx, PUSH_SEND_SUBSCRIBER, eventId))) return { outcome: "duplicate" };
    const device = await selectDevice(tx, payload.deviceId);
    if (!device || !pushEndpointAllowed(device.endpoint)) return { outcome: "no_device" };
    const message = await compose(tx, payload, device, deps.appUrl, eventId, now);
    if (!message) return { outcome: "no_access" };
    const answer = await deps.gateway.send(
      { endpoint: device.endpoint, p256dh: device.p256dh, auth: device.auth },
      pushPayload(message),
      { ttlSeconds: TTL_SECONDS, urgency: message.silent ? "normal" : "high" },
    );
    if (answer.outcome === "gone") await deleteGoneDevice(tx, device.id, device.endpoint);
    if (answer.outcome === "sent") await updateDevice(tx, device.id, { lastOkAt: now });
    return answer;
  });
}

function translator(locale: PushDeviceRow["locale"], namespace: string): NoticeTranslate {
  return createTranslator({
    locale,
    messages: MESSAGES[locale],
    namespace: namespace as "notifications.templates",
  }) as unknown as NoticeTranslate;
}

/** The words for this device, or null when the person may no longer read them here. */
async function compose(
  tx: DbExecutor,
  payload: SendPayload,
  device: PushDeviceRow,
  appUrl: string,
  eventId: string,
  now: Date,
): Promise<PushMessage | null> {
  const { locale, userId } = device;
  const page = (path: string) => `${appUrl.replace(/\/+$/, "")}/${locale}${path}`;
  const t = translator(locale, "notifications.push");
  if (payload.kind === "test") {
    return {
      title: t("testTitle"),
      body: t("testBody"),
      navigate: page("/profile"),
      // Its own tag each time: a push that replaces one with the same tag makes no sound.
      tag: `test-${eventId}`,
      silent: false,
      badge: await countUnread(tx, userId),
    };
  }
  // The device moved to someone else since the push was queued.
  const notice = payload.kind === "notice" ? await selectPushNotice(tx, payload.noticeId) : null;
  const owner = payload.kind === "more" ? payload.userId : notice?.userId;
  if (owner !== userId) return null;
  const actor = await actorOnBehalfOf(tx, {
    userId,
    job: PUSH_SEND_SUBSCRIBER,
    requestId: eventId,
    now,
  });
  if (!actor || (notice && !mayRead(actor, notice.template))) return null;
  const badge = await countUnread(tx, userId);
  if (payload.kind === "more" || !notice) {
    const count = payload.kind === "more" ? payload.count : 1;
    return {
      title: t("more", { count }),
      navigate: page("/notifications"),
      tag: `more-${eventId}`,
      silent: payload.silent,
      badge,
    };
  }
  const words = describeNotice(
    notice.template,
    notice.data as Data,
    translator(locale, "notifications.templates"),
    locale,
  );
  return {
    title: words.title,
    ...(words.body ? { body: words.body } : {}),
    navigate: page(
      notice.notificationId
        ? `/notifications/open/${notice.notificationId}`
        : (words.href ?? "/notifications"),
    ),
    tag: notice.id,
    silent: payload.silent,
    badge,
  };
}

/**
 * Every minute (worker): pushes held notices whose quiet hours are over
 * (through the person's rights, settings and limit again), one "N more" push
 * per finished burst, and removes old rows and devices not seen for 60 days.
 */
export async function sweepPush(
  db: Db,
  deps: Deps = {},
): Promise<{ released: number; summaries: number; deleted: number; unseen: number }> {
  const now = clock(deps);
  const released = await db.transaction(async (tx) => {
    const due = await lockDuePushes(tx, now, SWEEP_BATCH);
    // One order of people for every sweep, so two at once can't wait for each other.
    const byPerson = due.toSorted((a, b) =>
      a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0,
    );
    for (const row of byPerson) await release(tx, row, now);
    return due.length;
  });
  const quietSince = new Date(now.getTime() - SETTLE_MS);
  let summaries = 0;
  for (const userId of await selectPushFolded(db, quietSince)) {
    if (await db.transaction((tx) => summarize(tx, userId, quietSince, now))) summaries += 1;
  }
  const deleted = await deleteOldPushNotices(
    db,
    new Date(now.getTime() - KEEP_DAYS * DAY_MS),
    DELETE_BATCH,
  );
  const unseen = await deleteUnseenDevices(db, new Date(now.getTime() - UNSEEN_DAYS * DAY_MS));
  return { released, summaries, deleted, unseen };
}

async function release(tx: DbExecutor, row: PushNoticeRow, now: Date): Promise<void> {
  await lockPerson(tx, row.userId);
  const devices = await selectDevices(tx, row.userId);
  const delivery =
    devices.length === 0
      ? "no_device"
      : await recipient(
          tx,
          {
            userId: row.userId,
            template: row.template,
            category: row.category,
            requestId: row.id,
          },
          now,
        );
  if (typeof delivery === "string") {
    await setPushNoticeState(tx, row.id, "dropped", now);
    return;
  }
  const { state, until, silent } = await decide(tx, row.userId, delivery, now);
  await setPushNoticeState(tx, row.id, state, now, until);
  if (state === "sent") await queue(tx, devices, { kind: "notice", noticeId: row.id, silent });
}

async function summarize(
  tx: DbExecutor,
  userId: string,
  quietSince: Date,
  now: Date,
): Promise<boolean> {
  await lockPerson(tx, userId);
  const devices = await selectDevices(tx, userId);
  const actor =
    devices.length === 0
      ? null
      : await actorOnBehalfOf(tx, { userId, job: PUSH_SUBSCRIBER, requestId: newId(now), now });
  if (!actor) {
    await settlePushFolded(tx, userId, quietSince, "dropped", now);
    return false;
  }
  const delivery = await pushDelivery(tx, actor, "tasks");
  const quiet = quietUntil(delivery, now);
  if (quiet && delivery.quietMode === "hold") return false;
  const count = await settlePushFolded(tx, userId, quietSince, "summarized", now);
  if (count === 0) return false;
  await queue(tx, devices, { kind: "more", userId, count, silent: quiet !== null });
  return true;
}
