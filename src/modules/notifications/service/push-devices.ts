import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { deviceName, holdSession } from "@/modules/identity";
import { type ActorContext, authorize, type UserActor } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { Forbidden, NotFound, RateLimited } from "@/platform/problem";

import {
  deleteDevices,
  deletePersonDevices,
  lockDevice,
  lockPerson,
  type PushDeviceRow,
  selectDeviceByEndpoint,
  selectDevices,
  updateDevice,
  upsertDevice,
} from "../db/push";
import { MAX_ENDPOINT, pushEndpointAllowed, pushKeyValid } from "../engine/push-endpoint";
import { PUSH_REQUESTED } from "./push";

/**
 * The browsers and phones that get a person's pushes (ADR-119). Everyone
 * manages only their own. The address and keys a browser gives are secrets:
 * they are never returned, logged or audited.
 */
const SELF = "identity.self.manage" as const;
export const MAX_PUSH_DEVICES = 10;
const TEST_EVERY_MS = 60_000;

const deviceShape = {
  endpoint: z.string().max(MAX_ENDPOINT).refine(pushEndpointAllowed, "push_service"),
  // An uncompressed P-256 point and a 16-byte secret, base64url without padding (RFC 8291).
  p256dh: z
    .string()
    .regex(/^B[A-Za-z0-9_-]{86}$/)
    .refine(pushKeyValid, "push_key"),
  auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  locale: z.enum(["ro", "ru", "en"]),
};

export const savePushDeviceSchema = z.strictObject(deviceShape);
export const syncPushDeviceSchema = z.strictObject({ deviceId: z.uuid(), ...deviceShape });
export const removePushDeviceSchema = z.strictObject({ deviceId: z.uuid() });
export const testPushSchema = removePushDeviceSchema;

type Deps = { now?: () => Date };
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

export interface PushDeviceView {
  id: string;
  browser: string | null;
  os: string | null;
  createdAt: string;
}

function self(ctx: ActorContext): UserActor {
  authorize(ctx, SELF);
  if (ctx.kind !== "user") throw new Forbidden(SELF);
  return ctx;
}

/** "Chrome, Windows": enough to tell one's own devices apart, in the audit log too. */
function label(userAgent: string | null): string {
  const { browser, os } = deviceName(userAgent);
  return [browser, os].filter(Boolean).join(", ") || "unknown";
}

async function auditDevice(
  tx: DbExecutor,
  ctx: UserActor,
  what: "device_on" | "device_off",
  owner: string,
  userAgent: string | null,
): Promise<void> {
  await recordAudit(tx, ctx, {
    action: `notifications.push.${what}`,
    entityType: "user",
    entityId: owner,
    after: { device: label(userAgent) },
  });
}

function stateOf(actor: UserActor, data: z.infer<typeof savePushDeviceSchema>) {
  return {
    userId: actor.userId,
    sessionId: actor.sessionId ?? null,
    endpoint: data.endpoint,
    p256dh: data.p256dh,
    auth: data.auth,
    locale: data.locale,
    userAgent: actor.userAgent?.slice(0, 300) ?? null,
  };
}

/**
 * Ties this browser to the person. Their own keeps its id, so two tabs at once
 * agree on it; a shared computer moves from whoever had it on before, who gets
 * no more pushes here. At most 10 devices: the longest unused go.
 */
async function place(
  tx: DbExecutor,
  actor: UserActor,
  data: z.infer<typeof savePushDeviceSchema>,
  now: Date,
): Promise<string> {
  const state = stateOf(actor, data);
  const before = await selectDeviceByEndpoint(tx, data.endpoint);
  if (before?.userId === actor.userId) {
    await updateDevice(tx, before.id, { ...state, lastSeenAt: now });
    return before.id;
  }
  if (before) await auditDevice(tx, actor, "device_off", before.userId, before.userAgent);
  const id = newId();
  await upsertDevice(tx, id, state, now);
  const others = (await selectDevices(tx, actor.userId)).filter((d) => d.id !== id);
  await deleteDevices(
    tx,
    others.slice(MAX_PUSH_DEVICES - 1).map((d) => d.id),
  );
  await auditDevice(tx, actor, "device_on", actor.userId, state.userAgent);
  return id;
}

/** Holds the session, so ending it waits for this save and then removes the device. */
async function begin(tx: DbExecutor, actor: UserActor): Promise<void> {
  if (actor.sessionId && !(await holdSession(tx, actor.sessionId))) throw new Forbidden(SELF);
  await lockPerson(tx, actor.userId);
}

/** The person turned pushes on in this browser. */
export async function savePushDevice(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof savePushDeviceSchema>,
  deps: Deps = {},
): Promise<{ deviceId: string }> {
  const actor = self(ctx);
  const data = savePushDeviceSchema.parse(input);
  return db.transaction(async (tx) => {
    await begin(tx, actor);
    return { deviceId: await place(tx, actor, data, clock(deps)) };
  });
}

/**
 * Each visit from a browser with pushes on: ties the device to the current
 * session and takes over a changed address or language. Null when the device
 * is off now (turned off elsewhere, or an ended session), so the browser
 * unsubscribes. A browser where someone else signed in moves to them.
 */
export async function syncPushDevice(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof syncPushDeviceSchema>,
  deps: Deps = {},
): Promise<{ deviceId: string } | null> {
  const actor = self(ctx);
  const { deviceId, ...data } = syncPushDeviceSchema.parse(input);
  const now = clock(deps);
  return db.transaction(async (tx) => {
    await begin(tx, actor);
    const row = await lockDevice(tx, deviceId);
    if (row?.userId === actor.userId && row.endpoint !== data.endpoint) {
      const other = await selectDeviceByEndpoint(tx, data.endpoint);
      if (other) await deleteDevices(tx, [other.id]);
      await updateDevice(tx, row.id, { ...stateOf(actor, data), lastSeenAt: now });
      return { deviceId: row.id };
    }
    if (row) {
      return row.endpoint === data.endpoint
        ? { deviceId: await place(tx, actor, data, now) }
        : null;
    }
    // Another tab took this browser over a moment ago: its id is the right one.
    const taken = await selectDeviceByEndpoint(tx, data.endpoint);
    return taken?.userId === actor.userId ? { deviceId: taken.id } : null;
  });
}

export async function listMyPushDevices(
  db: DbExecutor,
  ctx: ActorContext,
): Promise<PushDeviceView[]> {
  const actor = self(ctx);
  return (await selectDevices(db, actor.userId)).map((d) => ({
    id: d.id,
    ...deviceName(d.userAgent),
    createdAt: d.createdAt.toISOString(),
  }));
}

/** One of the person's own devices; someone else's looks like one that is not there. */
async function own(tx: DbExecutor, actor: UserActor, id: string): Promise<PushDeviceRow> {
  const row = await lockDevice(tx, id);
  if (!row || row.userId !== actor.userId) throw new NotFound();
  return row;
}

export async function removePushDevice(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof removePushDeviceSchema>,
): Promise<void> {
  const actor = self(ctx);
  const { deviceId } = removePushDeviceSchema.parse(input);
  await db.transaction(async (tx) => {
    const row = await own(tx, actor, deviceId);
    await deleteDevices(tx, [row.id]);
    await auditDevice(tx, actor, "device_off", actor.userId, row.userAgent);
  });
}

/** A test push to one of the person's own devices, once a minute. The worker sends it. */
export async function sendTestPush(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof testPushSchema>,
  deps: Deps = {},
): Promise<void> {
  const actor = self(ctx);
  const { deviceId } = testPushSchema.parse(input);
  const now = clock(deps);
  await db.transaction(async (tx) => {
    const row = await own(tx, actor, deviceId);
    const wait = row.lastTestAt ? row.lastTestAt.getTime() + TEST_EVERY_MS - now.getTime() : 0;
    if (wait > 0) throw new RateLimited(Math.ceil(wait / 1000));
    await updateDevice(tx, row.id, { lastTestAt: now });
    await emit(tx, actor, {
      type: PUSH_REQUESTED,
      aggregateType: "push_subscription",
      aggregateId: row.id,
      payload: { kind: "test", deviceId: row.id },
    });
  });
}

/**
 * For identity, in its own authorized change: a sign-out or an ended session
 * takes that session's device, "Sign out everywhere", a password reset and
 * deactivation take all (`keepSession`: but the admin's own current one).
 */
export async function forgetPushDevices(
  tx: DbExecutor,
  input: { userId: string; sessionId?: string; keepSession?: string },
): Promise<number> {
  const { userId, ...only } = input;
  return deletePersonDevices(tx, userId, only);
}
