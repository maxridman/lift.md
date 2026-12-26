import { type ActorContext, authorize } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";

import { type AttemptUsage, callCost, maxCallCost, WEB_SEARCH_COST } from "../engine/cost";
import type { LINE_PURPOSES } from "../engine/limits";
import { wasRefusedByProvider } from "../ports";
import { cancelPaidCall, reservePaidCall, settleModelCall } from "./budget";
import { clock, type ClockDeps } from "./clock";

/**
 * One paid call of the parts search (ADR-108), counted in the search's own
 * monthly budget: reserve the most it can cost, make it, write the real cost.
 * Null when the budget can't cover it; "no_price" for a model whose price
 * isn't known here, which can't be kept inside a budget.
 */
export interface PaidSearchCall {
  userId: string;
  purpose: (typeof LINE_PURPOSES)["search"][number];
  model: string;
  /** The most text the model can be given, pages it finds included. */
  promptChars: number;
  maxOutputTokens: number;
  /** Web searches it may make. */
  maxSearches: number;
}

export async function runPaidSearchCall<T extends { usage: AttemptUsage[]; searches?: number }>(
  db: Db,
  ctx: ActorContext,
  call: PaidSearchCall,
  run: () => Promise<T>,
  deps: ClockDeps = {},
): Promise<{ status: "done"; reply: T } | { status: "budget" | "no_price" }> {
  authorize(ctx, "procurement.sourcing.use");
  const { userId, purpose, model, maxSearches } = call;
  const tokens = maxCallCost(model, call);
  if (tokens === null) return { status: "no_price" };
  const id = await reservePaidCall(
    db,
    ctx,
    {
      questionId: null,
      userId,
      provider: "anthropic",
      purpose,
      model,
      maxCostMicroUsd: tokens + maxSearches * WEB_SEARCH_COST,
    },
    clock(deps),
  );
  if (!id) return { status: "budget" };
  let reply;
  try {
    reply = await run();
  } catch (error) {
    // No answer at all (a timeout) may still be billed: that reservation stays.
    if (wasRefusedByProvider(error)) await cancelPaidCall(db, id, clock(deps));
    throw error;
  }
  const searched = (reply.searches ?? 0) * WEB_SEARCH_COST;
  await settleModelCall(db, id, reply.usage, clock(deps), searched);
  return { status: "done", reply };
}

/** What a finished search cost, for the test on real models. */
export const searchCost = (usage: readonly AttemptUsage[], searches: number): number | null => {
  const tokens = callCost(usage);
  return tokens === null ? null : tokens + searches * WEB_SEARCH_COST;
};
