/**
 * Administration > Settings > Tenders (ADR-095): the rules that pick
 * tenders (CPV codes and keywords), the look-back of the first run, the
 * submission platforms, and "Run Now". Also the daily notices sent after the
 * run: new suggestions to whoever decides, and near bid deadlines.
 */
import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { listPermissionHolders } from "@/modules/identity";
import { notifyUsers } from "@/modules/notifications";
import { type ActorContext, actingUser, authorize } from "@/platform/actor";
import { type DbExecutor, inTransaction } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { Conflict, NotFound } from "@/platform/problem";

import {
  countNewSuggestions,
  type RuleRow,
  selectActiveParticipations,
  selectRule,
  selectRules,
  selectSetting,
  selectSyncState,
  setRemindedDays,
  type SettingRow,
  type SyncStateRow,
  setRuleActive,
  updateSettingRow,
  upsertRule,
} from "../db/tenders";
import { cpvPrefix } from "../engine/match";
import { daysUntil, type TenderSource } from "../engine/tenders";
import { addRuleSchema, setRuleActiveSchema, updateTenderSettingsSchema } from "../schemas";
import { shortTitle, tellParticipants } from "./sync";

const SETTINGS = "tenders.settings" as const;
const DECIDE = "tenders.decide" as const;
const SOURCE: TenderSource = "mtender";
/** Reminders this many calendar days (Chisinau) before the bid deadline, nearest last. */
const REMIND_DAYS = [3, 1, 0] as const;

/** The reminder due now: the nearest step at or under the days left, if not sent yet. */
export function reminderDue(daysLeft: number, sent: number | null): number | null {
  const due = REMIND_DAYS.filter((d) => daysLeft <= d).at(-1);
  if (due === undefined) return null;
  return sent === null || sent > due ? due : null;
}

/** Outbox event of "Run Now"; the worker's `tenders.sync` queue takes it. */
export const TENDERS_SYNC_REQUESTED = "tenders.sync_requested.v1";

export interface Deps {
  now?: () => Date;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

export type TenderSettings = {
  setting: SettingRow;
  rules: RuleRow[];
  sync: SyncStateRow;
  /** A read started and hasn't finished (one older than two hours counts as dead). */
  running: boolean;
};

const STALE_RUN_MS = 2 * 3_600_000;
const isRunning = (state: SyncStateRow, now: Date): boolean =>
  state.startedAt !== null &&
  (state.finishedAt === null || state.finishedAt < state.startedAt) &&
  now.getTime() - state.startedAt.getTime() < STALE_RUN_MS;

export async function getTenderSettings(
  db: DbExecutor,
  ctx: ActorContext,
  deps: Deps = {},
): Promise<TenderSettings> {
  authorize(ctx, SETTINGS);
  const [setting, rules, sync] = await Promise.all([
    selectSetting(db),
    selectRules(db),
    selectSyncState(db, SOURCE),
  ]);
  return { setting, rules, sync, running: isRunning(sync, clock(deps)) };
}

export async function updateTenderSettings(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof updateTenderSettingsSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, SETTINGS);
  const data = updateTenderSettingsSchema.parse(input);
  const by = actingUser(ctx);
  await inTransaction(db, async (tx) => {
    const before = await selectSetting(tx);
    const ok = await updateSettingRow(tx, data.version, {
      lookbackDays: data.lookbackDays,
      platforms: data.platforms,
      updatedBy: by,
      updatedAt: clock(deps),
    });
    if (!ok) throw new Conflict("stale_tender_settings");
    await recordAudit(tx, ctx, {
      action: "tenders.settings.updated",
      entityType: "tender_setting",
      entityId: "1",
      before: { lookbackDays: before.lookbackDays, platforms: before.platforms },
      after: { lookbackDays: data.lookbackDays, platforms: data.platforms },
    });
  });
}

export async function addTenderRule(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof addRuleSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, SETTINGS);
  const data = addRuleSchema.parse(input);
  if (data.kind === "cpv") cpvPrefix(data.value);
  const by = actingUser(ctx);
  const now = clock(deps);
  return inTransaction(db, async (tx) => {
    const id = await upsertRule(tx, {
      id: newId(now),
      kind: data.kind,
      value: data.value,
      createdBy: by,
      createdAt: now,
    });
    await recordAudit(tx, ctx, {
      action: "tenders.rule.added",
      entityType: "tender_rule",
      entityId: id,
      after: { kind: data.kind, value: data.value },
    });
    return { id };
  });
}

export async function setTenderRuleActive(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof setRuleActiveSchema>,
): Promise<void> {
  authorize(ctx, SETTINGS);
  const data = setRuleActiveSchema.parse(input);
  await inTransaction(db, async (tx) => {
    const before = await selectRule(tx, data.id);
    if (!before) throw new NotFound();
    if (before.active === data.active) return;
    await setRuleActive(tx, data.id, data.active);
    await recordAudit(tx, ctx, {
      action: data.active ? "tenders.rule.switched_on" : "tenders.rule.switched_off",
      entityType: "tender_rule",
      entityId: data.id,
      before: { active: before.active },
      after: { active: data.active },
    });
  });
}

/** "Run Now": the worker reads the source at once (refused while a run is going). */
export async function requestTenderSync(
  db: DbExecutor,
  ctx: ActorContext,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, SETTINGS);
  const by = actingUser(ctx);
  const now = clock(deps);
  await inTransaction(db, async (tx) => {
    const state = await selectSyncState(tx, SOURCE, { lock: true });
    if (isRunning(state, now)) throw new Conflict("tenders_sync_running");
    await recordAudit(tx, ctx, {
      action: "tenders.sync.requested",
      entityType: "tender_sync",
      entityId: SOURCE,
    });
    await emit(tx, ctx, {
      type: TENDERS_SYNC_REQUESTED,
      aggregateType: "tender_sync",
      aggregateId: SOURCE,
      payload: { manual: true, requestedBy: by },
    });
  });
}

/**
 * After the daily run: one bell with the count of new open suggestions to
 * whoever decides, and a reminder 3, 1 and 0 days before each bid deadline
 * we are preparing or have submitted (only on the scheduled run, so a
 * "Run Now" the same day doesn't repeat them). Returns what was sent.
 */
export async function sendTenderNotices(
  db: DbExecutor,
  ctx: ActorContext,
  input: { since: Date; reminders?: boolean },
  deps: Deps = {},
): Promise<{ suggestions: number; reminders: number }> {
  authorize(ctx, DECIDE);
  const now = clock(deps);
  const suggestions = await countNewSuggestions(db, input.since, now);
  if (suggestions > 0) {
    const userIds = await listPermissionHolders(db, ctx, { permission: DECIDE });
    await notifyUsers(db, ctx, {
      template: "tenders.suggestions.new",
      userIds,
      data: { count: suggestions },
    });
  }
  let reminders = 0;
  if (input.reminders === false) return { suggestions, reminders };
  for (const p of await selectActiveParticipations(db)) {
    if (!p.bidDeadline || p.bidDeadline <= now) continue;
    const days = daysUntil(p.bidDeadline, now);
    const due = reminderDue(days, p.remindedDays);
    if (due === null) continue;
    await inTransaction(db, async (tx) => {
      await tellParticipants(tx, ctx, p.leadUserId, {
        template: "tenders.deadline.soon",
        data: { tenderId: p.id, title: shortTitle(p.title), days },
      });
      await setRemindedDays(tx, p.id, due);
    });
    reminders += 1;
  }
  return { suggestions, reminders };
}
