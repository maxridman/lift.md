import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { notifyPermissionHolders } from "@/modules/notifications";
import { actingUser, type ActorContext, authorize } from "@/platform/actor";
import { type Db, type DbExecutor, inTransaction } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict } from "@/platform/problem";

import {
  clearBudgetNotices,
  insertBudgetNotice,
  insertPaidCall,
  type QuestionCounts,
  selectCounts,
  selectSettings,
  selectSpendLines,
  settlePaidCall,
  type SpendLine,
  sumSpent,
  updateBudget,
} from "../db/assistant";
import { type AttemptUsage, callCost, centsToMicro } from "../engine/cost";
import { WARN_SHARE } from "../engine/limits";
import { saveBudgetSchema } from "../schemas";
import { clock, type ClockDeps, monthOf } from "./clock";

/*
 * The monthly budget (ADR-105, plan sections 5 and 9). Before every paid call
 * the worker reserves the most it can cost, under a lock on the settings row,
 * and writes the real cost after. A call whose outcome is unknown keeps its
 * reservation, so the limit can be reached early. It can be passed only by the
 * difference of one call: a reservation covers one attempt on the chosen model,
 * and the provider may answer a declined question with a second one.
 */
const MANAGE = "assistant.manage" as const;

export interface PaidCall {
  questionId: string;
  userId: string;
  provider: "anthropic" | "elevenlabs";
  purpose: "pick" | "answer" | "hear" | "speak";
  model: string;
  maxCostMicroUsd: number;
}

/** The reserved call's id, or null when this month's budget can't cover it. */
export async function reservePaidCall(
  db: Db,
  ctx: ActorContext,
  call: PaidCall,
  now: Date,
): Promise<string | null> {
  return inTransaction(db, async (tx) => {
    const { month, start } = monthOf(now);
    const budget = centsToMicro((await selectSettings(tx, { lock: true })).monthlyBudgetCents);
    const after = (await sumSpent(tx, start)) + call.maxCostMicroUsd;
    const level = after > budget ? "reached" : after >= budget * WARN_SHARE ? "warning" : null;
    if (level && (await insertBudgetNotice(tx, month, level))) {
      await notifyPermissionHolders(tx, ctx, {
        template: level === "reached" ? "assistant.budget.reached" : "assistant.budget.warning",
        data: { month, budget: Math.round(budget / 1_000_000) },
      });
    }
    if (level === "reached") return null;
    const id = newId(now);
    await insertPaidCall(tx, {
      id,
      questionId: call.questionId,
      userId: call.userId,
      provider: call.provider,
      purpose: call.purpose,
      model: call.model,
      reservedMicroUsd: call.maxCostMicroUsd,
      createdAt: now,
    });
    return id;
  });
}

const sumOf = (usage: readonly AttemptUsage[], pick: (u: AttemptUsage) => number) =>
  usage.reduce((n, u) => n + pick(u), 0);

/** Writes what a model call cost. An unknown price or missing usage keeps the reservation. */
export async function settleModelCall(
  db: DbExecutor,
  id: string,
  usage: readonly AttemptUsage[],
  now: Date,
): Promise<void> {
  const last = usage.at(-1);
  if (!last) return;
  await settlePaidCall(db, id, {
    costMicroUsd: callCost(usage),
    inputTokens: sumOf(usage, (u) => u.input + u.cacheWrite),
    cachedTokens: sumOf(usage, (u) => u.cacheRead),
    outputTokens: sumOf(usage, (u) => u.output),
    settledAt: now,
    model: last.model,
  });
}

/** Writes the cost of a call that isn't priced by tokens. */
export async function settleCall(
  db: DbExecutor,
  id: string,
  costMicroUsd: number,
  now: Date,
): Promise<void> {
  await settlePaidCall(db, id, { costMicroUsd, settledAt: now });
}

/** The provider refused the call: nothing to pay. */
export async function cancelPaidCall(db: DbExecutor, id: string, now: Date): Promise<void> {
  await settlePaidCall(db, id, { costMicroUsd: 0, settledAt: now });
}

export interface AssistantUse {
  month: string;
  budgetUsd: number;
  version: number;
  spentMicroUsd: number;
  counts: QuestionCounts;
  lines: SpendLine[];
}

/** This month's cost and counts for the Global Admin. Never whose questions, nor their words. */
export async function getAssistantUse(
  db: DbExecutor,
  ctx: ActorContext,
  deps: ClockDeps = {},
): Promise<AssistantUse> {
  authorize(ctx, MANAGE);
  const { month, start } = monthOf(clock(deps));
  const [row, spentMicroUsd, counts, lines] = [
    await selectSettings(db),
    await sumSpent(db, start),
    await selectCounts(db, start),
    await selectSpendLines(db, start),
  ];
  return {
    month,
    budgetUsd: Math.round(row.monthlyBudgetCents / 100),
    version: row.version,
    spentMicroUsd,
    counts,
    lines,
  };
}

export async function saveAssistantBudget(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof saveBudgetSchema>,
  deps: ClockDeps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = saveBudgetSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const now = clock(deps);
  await inTransaction(db, async (tx) => {
    const before = await selectSettings(tx, { lock: true });
    if (before.version !== data.version) throw new Conflict("stale");
    const cents = data.monthlyBudgetUsd * 100;
    if (cents === before.monthlyBudgetCents) return;
    await updateBudget(tx, { monthlyBudgetCents: cents, updatedBy: by, updatedAt: now });
    await clearBudgetNotices(tx, monthOf(now).month);
    await recordAudit(tx, ctx, {
      action: "assistant.settings.save",
      entityType: "assistant_settings",
      entityId: "1",
      before: { monthlyBudgetCents: before.monthlyBudgetCents },
      after: { monthlyBudgetCents: cents },
    });
  });
}
