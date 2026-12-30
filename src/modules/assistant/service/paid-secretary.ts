import { type ActorContext, authorize } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";

import { type AttemptUsage, callingCost, maxCallCost } from "../engine/cost";
import { cancelPaidCall, reservePaidCall, settleCall, settleModelCall } from "./budget";

/**
 * What the voice secretary pays for (ADR-123), in its own monthly budget: the
 * voice of a whole call, held before the call for its longest length, and each
 * request to the model. The actor also needs `secretary.manage`, because the
 * bell about the budget goes to those who hold it.
 */
const CALL = "secretary.call" as const;

/** The held amount's id, or null when this month's budget can't cover a call. */
export async function reserveVoice(
  db: Db,
  ctx: ActorContext,
  call: { userId: string; maxSeconds: number },
  now: Date,
): Promise<string | null> {
  authorize(ctx, CALL);
  return reservePaidCall(
    db,
    ctx,
    {
      questionId: null,
      userId: call.userId,
      provider: "elevenlabs",
      purpose: "voice",
      model: "speech-engine",
      maxCostMicroUsd: callingCost(call.maxSeconds),
    },
    now,
  );
}

/** What the call cost, by its real length; zero seconds when it never started. */
export async function settleVoice(
  db: DbExecutor,
  ctx: ActorContext,
  id: string,
  seconds: number,
  now: Date,
): Promise<void> {
  authorize(ctx, CALL);
  await settleCall(db, id, callingCost(seconds), now);
}

/** Holds the most one request to the model can cost; "no_price" for a model we can't price. */
export async function reserveTalk(
  db: Db,
  ctx: ActorContext,
  call: { userId: string; model: string; promptChars: number; maxOutputTokens: number },
  now: Date,
): Promise<string | "budget" | "no_price"> {
  authorize(ctx, CALL);
  const maxCostMicroUsd = maxCallCost(call.model, call);
  if (maxCostMicroUsd === null) return "no_price";
  const id = await reservePaidCall(
    db,
    ctx,
    {
      questionId: null,
      userId: call.userId,
      provider: "anthropic",
      purpose: "talk",
      model: call.model,
      maxCostMicroUsd,
    },
    now,
  );
  return id ?? "budget";
}

/** The real cost; a request cut short without its usage keeps what was held. */
export async function settleTalk(
  db: DbExecutor,
  ctx: ActorContext,
  id: string,
  usage: readonly AttemptUsage[],
  now: Date,
): Promise<void> {
  authorize(ctx, CALL);
  await settleModelCall(db, id, usage, now);
}

export async function cancelTalk(
  db: DbExecutor,
  ctx: ActorContext,
  id: string,
  now: Date,
): Promise<void> {
  authorize(ctx, CALL);
  await cancelPaidCall(db, id, now);
}
