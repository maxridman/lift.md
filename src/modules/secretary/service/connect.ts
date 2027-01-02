import { createHash } from "node:crypto";
import { z } from "zod";

import { reserveVoice, settleVoice } from "@/modules/assistant";
import { recordAudit } from "@/modules/audit";
import { actorForOpenSession } from "@/modules/identity";
import { type ActorContext, authorize, can } from "@/platform/actor";
import { type Db, inTransaction } from "@/platform/db/transaction";

import {
  type CallRow,
  deleteOld,
  type EngineRow,
  markPaid,
  markReady,
  saveEngineRow,
  selectCall,
  selectEngine,
  selectLostCalls,
  selectPerson,
  selectSettings,
  type SettingsRow,
} from "../db/secretary";
import {
  type CallFailure,
  type CallLocale,
  CONNECT_MS,
  KEEP_DAYS,
  KEYS_FRESH_MS,
  LOST_MS,
  MAX_CALL_SECONDS,
} from "../engine/limits";
import { addressOf, greetingFor } from "../engine/persona";
import { type EngineConfig, refusedStatus, type VoiceProvider } from "../ports";
import { finish } from "./calls";
import { clock, type ClockDeps } from "./clock";
import { formatOf } from "./format";

/*
 * Getting the line, in the worker (ADR-123): hold the money, make sure the
 * provider's engine for this language sounds as the settings say, and get a
 * one-time pass. Someone is waiting, so there is one try; they can call again.
 */
const CALL = "secretary.call" as const;
const DAY_MS = 86_400_000;
/** Raise it when the adapter's fixed engine settings change, so every engine is set again. */
const CONFIG_REVISION = 3;
/** Stored for an engine that may not greet: never equal to a hash, so the next call sets it again. */
const NO_GREETING = "no-greeting";

export interface ConnectDeps extends ClockDeps {
  /** Undefined without ELEVENLABS_API_KEY. */
  provider?: VoiceProvider;
  /** The voice service's public wss address; undefined when it isn't set up. */
  voiceUrl?: string;
  onError?: (error: unknown) => void;
}
export type ConnectOutcome = "ready" | "skipped" | CallFailure;

const jobSchema = z.object({ callId: z.uuid() });

const hashOf = (config: EngineConfig) =>
  createHash("sha256")
    .update(JSON.stringify([CONFIG_REVISION, config]))
    .digest("hex");

const configFor = (
  settings: SettingsRow,
  locale: CallLocale,
  provider: VoiceProvider,
  url: string,
): EngineConfig => ({
  locale,
  name: `lift.md secretary (${locale})`,
  url,
  voiceId:
    { ro: settings.voiceIdRo, ru: settings.voiceIdRu, en: settings.voiceIdEn }[locale] ??
    provider.defaultVoiceId,
  voiceModel: settings.voiceModel,
  speed: settings.speed / 100,
  stability: settings.stability / 100,
  maxSeconds: MAX_CALL_SECONDS,
});

const isGone = (error: unknown) => refusedStatus(error) === 404;

/** The engine for the call's language, created or changed when the settings have moved on. */
async function readyEngine(
  db: Db,
  locale: CallLocale,
  provider: VoiceProvider,
  url: string,
  now: Date,
  /** False: don't trust the stored row, ask the provider. */
  trust = true,
): Promise<EngineRow> {
  const config = configFor(await selectSettings(db), locale, provider, url);
  const configHash = hashOf(config);
  const known = await selectEngine(db, { locale });
  const same = known?.configHash === configHash;
  if (trust && known && same && now.getTime() - known.syncedAt.getTime() < KEYS_FRESH_MS)
    return known;
  const asked = same
    ? provider.readEngine(known.engineId)
    : provider.saveEngine(config, known?.engineId ?? null);
  const identity = await asked.catch((error: unknown) => {
    // Deleted at the provider: start a new one.
    if (known && isGone(error)) return provider.saveEngine(config, null);
    throw error;
  });
  const { greets, ...rest } = identity;
  const row: EngineRow = {
    locale,
    ...rest,
    configHash: greets ? configHash : NO_GREETING,
    syncedAt: now,
  };
  await inTransaction(db, (tx) => saveEngineRow(tx, row));
  return row;
}

async function failureOf(
  db: Db,
  ctx: ActorContext,
  call: CallRow,
  deps: ConnectDeps,
): Promise<CallFailure | null> {
  const now = clock(deps);
  const { provider, voiceUrl } = deps;
  if (!provider || !voiceUrl) return "not_configured";
  const caller = await actorForOpenSession(db, {
    userId: call.userId,
    sessionId: call.sessionId,
    requestId: ctx.requestId,
    now,
  });
  if (!caller || !can(caller, CALL)) return "no_access";
  const held = { userId: call.userId, maxSeconds: MAX_CALL_SECONDS };
  const paidCallId = await reserveVoice(db, ctx, held, now);
  if (!paidCallId) return "budget";
  // From here whoever ends the call settles the money, also after a crash.
  if (!(await markPaid(db, call.id, paidCallId))) {
    await settleVoice(db, ctx, paidCallId, 0, clock(deps));
    return null;
  }
  try {
    let engine = await readyEngine(db, call.locale, provider, voiceUrl, now);
    const line = await provider.openLine(engine.engineId).catch(async (error: unknown) => {
      if (!isGone(error)) throw error;
      engine = await readyEngine(db, call.locale, provider, voiceUrl, now, false);
      return provider.openLine(engine.engineId);
    });
    // Our own first words on such an engine would end the call at once.
    const greets = engine.configHash !== NO_GREETING;
    if (!greets) deps.onError?.(new Error("the voice engine does not allow a greeting"));
    const format = formatOf(await selectPerson(db, call.userId));
    const address = addressOf({ name: caller.name ?? "", role: "" }, format, call.locale);
    await markReady(db, call.id, {
      ...line,
      engineId: engine.engineId,
      greeting: greets ? greetingFor(address, call.locale) : "",
    });
    return null;
  } catch (error) {
    deps.onError?.(error);
    // The key is wrong or lacks a right: calling again won't help.
    const status = refusedStatus(error);
    return status === 401 || status === 403 ? "not_configured" : "unavailable";
  }
}

/** Gets the line for one asked-for call; every outcome is written to the call. */
export async function connectCall(
  db: Db,
  ctx: ActorContext,
  job: { payload: unknown },
  deps: ConnectDeps = {},
): Promise<ConnectOutcome> {
  authorize(ctx, CALL);
  const { callId } = jobSchema.parse(job.payload);
  const call = await selectCall(db, callId);
  if (call?.status !== "requested") return "skipped";
  const late = clock(deps).getTime() - call.createdAt.getTime() > CONNECT_MS;
  const failure = late ? "unavailable" : await failureOf(db, ctx, call, deps);
  if (!failure) return "ready";
  await inTransaction(db, (tx) => finish(tx, ctx, callId, { failure, now: clock(deps) }));
  return failure;
}

/** The worker's sweep: ends calls left hanging and deletes old ones. */
export async function sweepSecretary(
  db: Db,
  ctx: ActorContext,
  deps: ClockDeps = {},
): Promise<{ ended: number; deleted: number }> {
  authorize(ctx, CALL);
  const now = clock(deps);
  const ago = (ms: number) => new Date(now.getTime() - ms);
  return inTransaction(db, async (tx) => {
    const lost = await selectLostCalls(tx, { requested: ago(CONNECT_MS), any: ago(LOST_MS) });
    for (const { id, status } of lost) {
      await finish(tx, ctx, id, { failure: status === "requested" ? "unavailable" : null, now });
    }
    const deleted = await deleteOld(tx, ago(KEEP_DAYS * DAY_MS));
    if (deleted > 0) {
      await recordAudit(tx, ctx, {
        action: "secretary.call.sweep",
        entityType: "secretary_call",
        entityId: "sweep",
        before: null,
        after: { deleted },
      });
    }
    return { ended: lost.length, deleted };
  });
}
