import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize } from "@/platform/actor";
import { addDays, todayInChisinau } from "@/platform/dates";
import type { Db } from "@/platform/db/transaction";
import { parseRateE6 } from "@/platform/money";

import {
  insertBankDayRead,
  lockBankDay,
  selectBankDaysRead,
  selectBankRates,
  selectOfficialRates,
  upsertBankRate,
} from "../db/rates";
import { isForeignCurrency } from "../engine/currencies";
import { nearOfficial } from "../engine/plausible";
import type { BankBoard, BankRateFeed, BankRatePair } from "../ports";

/** Our bank's rates read through a service (ADR-110). */

/** Past days read when they are missing: as far back as the history shows. */
const FILL_DAYS = 29;
/** After this many days that can't be read, leave the rest to the next run. */
const MAX_FAILED = 3;
/** The National Bank's rate a day is compared with may be this old. */
const OFFICIAL_AGE_DAYS = 7;
/** A board older than this is no longer a weekend or a holiday: the service has stopped reading. */
const MAX_BOARD_AGE_DAYS = 4;

export interface BankSyncResult {
  /** Days with a new or changed rate. */
  saved: string[];
  /** Rates left out: too far from the National Bank's. */
  doubtful: { day: string; currency: string }[];
  /** Past days that couldn't be read; the next run asks again. */
  failed: { day: string; reason: string }[];
  /** Why today's board couldn't be used; null when it was, or when it isn't out yet. */
  todayFailed: string | null;
}

/** Saves the rates of a day that differ from what was read before; what a person typed stays. */
async function saveRates(
  db: Db,
  ctx: ActorContext,
  day: string,
  rates: readonly BankRatePair[],
  at: Date,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    await lockBankDay(tx, day);
    const kept = new Map((await selectBankRates(tx, day, day)).map((r) => [r.currency, r]));
    const same = (a: string, b: string) => parseRateE6(a) === parseRateE6(b);
    const changed = rates.filter((r) => {
      const k = kept.get(r.currency);
      return !k || (k.updatedBy === null && !(same(k.buy, r.buy) && same(k.sell, r.sell)));
    });
    if (changed.length === 0) return false;
    for (const { currency, buy, sell } of changed) {
      await upsertBankRate(tx, { currency, day, buy, sell, updatedBy: null, updatedAt: at });
    }
    const before = changed.flatMap(({ currency }) => {
      const k = kept.get(currency);
      return k ? [[currency, { buy: k.buy, sell: k.sell }] as const] : [];
    });
    await recordAudit(tx, ctx, {
      action: "currency.bank_rate.read",
      entityType: "exchange_rate",
      entityId: day,
      before: before.length > 0 ? Object.fromEntries(before) : null,
      after: Object.fromEntries(changed.map((r) => [r.currency, { buy: r.buy, sell: r.sell }])),
    });
    return true;
  });
}

/** Keeps a board's plausible rates; throws when the National Bank's aren't there to compare with. */
async function keepBoard(db: Db, ctx: ActorContext, { day, rates }: BankBoard, at: Date) {
  const known = await selectOfficialRates(db, addDays(day, -OFFICIAL_AGE_DAYS), day);
  const ours = rates
    .filter((r) => isForeignCurrency(r.currency))
    .map((rate) => {
      const official = known.find((o) => o.currency === rate.currency)?.rate;
      if (!official) throw new Error(`no official rate of ${rate.currency} to compare with`);
      return { rate, near: nearOfficial(rate, official) };
    });
  if (ours.length === 0) throw new Error("none of our currencies");
  const usable = ours.filter((r) => r.near).map((r) => r.rate);
  return {
    saved: await saveRates(db, ctx, day, usable, at),
    doubtful: ours.filter((r) => !r.near).map((r) => r.rate.currency),
  };
}

/**
 * Reads today's board, which may change during the day, and each of the last
 * days once after it has ended, so a day keeps its last board.
 */
export async function syncBankRates(
  db: Db,
  ctx: ActorContext,
  deps: { feed: BankRateFeed; now?: () => Date },
): Promise<BankSyncResult> {
  authorize(ctx, "currency.manage");
  const at = (deps.now ?? (() => new Date()))();
  const today = todayInChisinau(at);
  const saved: string[] = [];
  const doubtful: BankSyncResult["doubtful"] = [];
  const failed: BankSyncResult["failed"] = [];
  /** Keeps a board only for its own day: for a closed one the service gives an earlier board. */
  const keep = async (board: BankBoard | null, day: string): Promise<void> => {
    if (board?.day !== day) return;
    const result = await keepBoard(db, ctx, board, at);
    if (result.saved) saved.push(day);
    doubtful.push(...result.doubtful.map((currency) => ({ day, currency })));
  };

  let todayFailed: string | null = null;
  try {
    const board = await deps.feed.latest();
    await keep(board, today);
    if (board.day < addDays(today, -MAX_BOARD_AGE_DAYS)) {
      todayFailed = `the newest board is of ${board.day}`;
    }
  } catch (error) {
    todayFailed = (error as Error).message;
  }
  if (doubtful.length > 0) {
    todayFailed = `far from the official rate: ${doubtful.map((d) => d.currency).join(", ")}`;
  }

  const days = Array.from({ length: FILL_DAYS }, (_, i) => addDays(today, -1 - i));
  const read = new Set(await selectBankDaysRead(db, days.at(-1)!));
  for (const day of days.filter((d) => !read.has(d))) {
    if (failed.length >= MAX_FAILED) break;
    try {
      await keep(await deps.feed.on(day), day);
      await insertBankDayRead(db, day, at);
    } catch (error) {
      failed.push({ day, reason: (error as Error).message });
    }
  }
  return { saved, doubtful, failed, todayFailed };
}
