import { z } from "zod";

import { type ActorContext, actingUser, authorize, can } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { Forbidden } from "@/platform/problem";

import {
  selectDeliverySetting,
  selectPreferences,
  upsertDeliverySetting,
  upsertPreferences,
} from "../db/preferences";
import { NOTICE_CATEGORIES, type NoticeCategory } from "../db/schema";
import { categoryPermissions } from "./categories";

/**
 * A person's own notice settings (ADR-097, Max 2026-12-19): per kind of
 * notice, the CRM bell, Telegram and push (ADR-119); quiet hours and a burst
 * limit for Telegram and push, each counting its own messages. Their own preference (CLAUDE.md exception): no audit row.
 */
const SELF = "identity.self.manage" as const;

export const BURST_LIMITS = [3, 5, 10] as const;
export type BurstLimit = (typeof BURST_LIMITS)[number] | null;

export interface DeliverySettings {
  quietEnabled: boolean;
  /** Minutes after Chisinau midnight, 30-minute steps. */
  quietFrom: number;
  quietTo: number;
  /** Notices in 10 minutes, in Telegram and as pushes alike; null means no limit. */
  burstLimit: BurstLimit;
  /** In quiet hours: send at once without sound, or hold until they end (Max 2026-12-19). */
  quietMode: QuietMode;
}

export const QUIET_MODES = ["silent", "hold"] as const;
export type QuietMode = (typeof QUIET_MODES)[number];

export const DEFAULT_DELIVERY: DeliverySettings = {
  quietEnabled: true,
  quietFrom: 20 * 60,
  quietTo: 8 * 60,
  burstLimit: 5,
  quietMode: "silent",
};

export interface CategorySetting {
  category: NoticeCategory;
  bell: boolean;
  telegram: boolean;
  push: boolean;
}

export interface NoticeSettings extends DeliverySettings {
  categories: CategorySetting[];
}

/** The kinds of notice this person can receive at all. */
function visibleCategories(ctx: ActorContext): NoticeCategory[] {
  return NOTICE_CATEGORIES.filter((c) => categoryPermissions(c).some((p) => can(ctx, p)));
}

function toQuietMode(value: string | undefined): QuietMode {
  return value === "hold" ? "hold" : "silent";
}

function toBurst(value: number | null | undefined): BurstLimit {
  return value === 3 || value === 5 || value === 10 ? value : null;
}

function toDelivery(row: Awaited<ReturnType<typeof selectDeliverySetting>>): DeliverySettings {
  if (!row) return DEFAULT_DELIVERY;
  return {
    ...row,
    burstLimit: toBurst(row.burstLimit),
    quietMode: toQuietMode(row.quietMode),
  };
}

export async function getMyNoticeSettings(
  db: DbExecutor,
  ctx: ActorContext,
): Promise<NoticeSettings> {
  authorize(ctx, SELF);
  const userId = actingUser(ctx, SELF);
  const [rows, delivery] = await Promise.all([
    selectPreferences(db, userId),
    selectDeliverySetting(db, userId),
  ]);
  const byCategory = new Map(rows.map((r) => [r.category, r]));
  return {
    categories: visibleCategories(ctx).map((category) => ({
      category,
      bell: byCategory.get(category)?.bell ?? true,
      telegram: byCategory.get(category)?.telegram ?? true,
      push: byCategory.get(category)?.push ?? true,
    })),
    ...toDelivery(delivery),
  };
}

const minutes = z
  .number()
  .int()
  .min(0)
  .max(1410)
  .refine((m) => m % 30 === 0, "30-minute steps");

export const saveNoticeSettingsSchema = z
  .strictObject({
    categories: z
      .array(
        z.strictObject({
          category: z.enum(NOTICE_CATEGORIES),
          bell: z.boolean(),
          telegram: z.boolean(),
          // Absent from a tab opened before push existed: the saved choice stays.
          push: z.boolean().optional(),
        }),
      )
      .max(NOTICE_CATEGORIES.length),
    quietEnabled: z.boolean(),
    quietFrom: minutes,
    quietTo: minutes,
    burstLimit: z.union([z.literal(3), z.literal(5), z.literal(10), z.null()]),
    quietMode: z.enum(QUIET_MODES),
  })
  .refine((v) => v.quietFrom !== v.quietTo, { path: ["quietTo"], message: "same_time" })
  .refine((v) => new Set(v.categories.map((c) => c.category)).size === v.categories.length, {
    path: ["categories"],
    message: "duplicate",
  });

export async function saveMyNoticeSettings(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof saveNoticeSettingsSchema>,
  deps: { now?: () => Date } = {},
): Promise<NoticeSettings> {
  authorize(ctx, SELF);
  const userId = actingUser(ctx, SELF);
  const value = saveNoticeSettingsSchema.parse(input);
  const visible = new Set(visibleCategories(ctx));
  if (value.categories.some((c) => !visible.has(c.category))) throw new Forbidden(SELF);
  const at = (deps.now ?? (() => new Date()))();
  return db.transaction(async (tx) => {
    const before = new Map((await selectPreferences(tx, userId)).map((r) => [r.category, r.push]));
    await upsertPreferences(
      tx,
      userId,
      value.categories.map((c) => ({ ...c, push: c.push ?? before.get(c.category) ?? true })),
      at,
    );
    await upsertDeliverySetting(
      tx,
      userId,
      {
        quietEnabled: value.quietEnabled,
        quietFrom: value.quietFrom,
        quietTo: value.quietTo,
        burstLimit: value.burstLimit,
        quietMode: value.quietMode,
      },
      at,
    );
    return getMyNoticeSettings(tx, ctx);
  });
}

/**
 * For the worker acting for the person: whether a kind of notice goes to
 * their Telegram (ADR-097), and when it may arrive.
 */
export async function getMyTelegramDelivery(
  db: DbExecutor,
  ctx: ActorContext,
  category: NoticeCategory,
): Promise<DeliverySettings & { telegram: boolean }> {
  authorize(ctx, SELF);
  const { on, delivery } = await channelDelivery(db, actingUser(ctx, SELF), category, "telegram");
  return { telegram: on, ...delivery };
}

/** The same for pushes to the person's devices (ADR-119). */
export async function getMyPushDelivery(
  db: DbExecutor,
  ctx: ActorContext,
  category: NoticeCategory,
): Promise<DeliverySettings & { push: boolean }> {
  authorize(ctx, SELF);
  const { on, delivery } = await channelDelivery(db, actingUser(ctx, SELF), category, "push");
  return { push: on, ...delivery };
}

async function channelDelivery(
  db: DbExecutor,
  userId: string,
  category: NoticeCategory,
  channel: "telegram" | "push",
): Promise<{ on: boolean; delivery: DeliverySettings }> {
  const [rows, delivery] = await Promise.all([
    selectPreferences(db, userId),
    selectDeliverySetting(db, userId),
  ]);
  return {
    on: rows.find((r) => r.category === category)?.[channel] ?? true,
    delivery: toDelivery(delivery),
  };
}
