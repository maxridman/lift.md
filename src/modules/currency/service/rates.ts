import { recordAudit } from "@/modules/audit";
import { type ActorContext, actingUser, authorize } from "@/platform/actor";
import { addDays, todayInChisinau } from "@/platform/dates";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { Conflict } from "@/platform/problem";
import type { z } from "zod";

import {
  insertOfficialRates,
  selectBankRates,
  selectOfficialDays,
  selectOfficialRates,
  upsertBankRate,
} from "../db/rates";
import { type ForeignCurrency, FOREIGN_CURRENCIES, isForeignCurrency } from "../engine/currencies";
import type { ExchangeRateFeed } from "../ports";
import { setBankRatesSchema } from "../schemas";

/** Exchange rates (ADR-107): the National Bank's, and our bank's for companies. */

const READ = "currency.read" as const;
const MANAGE = "currency.manage" as const;
/** Days read back, so a few missed runs leave no gap. */
const FILL_DAYS = 7;
/** How old the latest known rate may be to stand in for a day. */
const MAX_AGE_DAYS = 7;
const HISTORY_DAYS = 30;
/** Our bank's rates can be typed or corrected this far back. */
const OLDEST_BANK_DAYS = 365;

interface Deps {
  now?: () => Date;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

export interface OfficialRateView {
  currency: ForeignCurrency;
  /** Lei for one unit. */
  rate: string;
  day: string;
}
export interface BankRateView {
  currency: ForeignCurrency;
  /** The bank buys the currency from us; it sells it to us for `sell`. */
  buy: string;
  sell: string;
  day: string;
}
export interface CurrentRates {
  today: string;
  official: OfficialRateView[];
  bank: BankRateView[];
}

/** The first (newest) row of each currency, in the order currencies are shown. */
function latest<R extends { currency: string }>(rows: readonly R[]) {
  return FOREIGN_CURRENCIES.flatMap((currency) => {
    const row = rows.find((r) => r.currency === currency);
    return row ? [{ ...row, currency }] : [];
  });
}

const officialView = (r: { currency: ForeignCurrency; rate: string; day: string }) => ({
  currency: r.currency,
  rate: r.rate,
  day: r.day,
});
const bankView = (r: { currency: ForeignCurrency; buy: string; sell: string; day: string }) => ({
  currency: r.currency,
  buy: r.buy,
  sell: r.sell,
  day: r.day,
});

/** The latest rates of the last week, for the top bar and the calculator. */
export async function currentRates(
  db: DbExecutor,
  ctx: ActorContext,
  deps: Deps = {},
): Promise<CurrentRates> {
  authorize(ctx, READ);
  const today = todayInChisinau(clock(deps));
  const from = addDays(today, -MAX_AGE_DAYS);
  const [official, bank] = await Promise.all([
    selectOfficialRates(db, from, today),
    selectBankRates(db, from, today),
  ]);
  return {
    today,
    official: latest(official).map(officialView),
    bank: latest(bank).map(bankView),
  };
}

export interface RateDay {
  day: string;
  currency: ForeignCurrency;
  official: string | null;
  buy: string | null;
  sell: string | null;
}

/** The last 30 days, newest first: a contract may need an earlier day's rate. */
export async function rateHistory(
  db: DbExecutor,
  ctx: ActorContext,
  deps: Deps = {},
): Promise<RateDay[]> {
  authorize(ctx, READ);
  const today = todayInChisinau(clock(deps));
  const from = addDays(today, 1 - HISTORY_DAYS);
  const [official, bank] = await Promise.all([
    selectOfficialRates(db, from, today),
    selectBankRates(db, from, today),
  ]);
  const key = (r: { day: string; currency: string }) => `${r.day} ${r.currency}`;
  const officialOf = new Map(official.map((r) => [key(r), r]));
  const bankOf = new Map(bank.map((r) => [key(r), r]));
  return Array.from({ length: HISTORY_DAYS }, (_, i) => addDays(today, -i)).flatMap((day) =>
    FOREIGN_CURRENCIES.flatMap((currency) => {
      const o = officialOf.get(key({ day, currency }));
      const b = bankOf.get(key({ day, currency }));
      if (!o && !b) return [];
      return [
        { day, currency, official: o?.rate ?? null, buy: b?.buy ?? null, sell: b?.sell ?? null },
      ];
    }),
  );
}

/** The National Bank's rate for a day, or the latest one in the week before it. */
export async function officialRateOn(
  db: DbExecutor,
  ctx: ActorContext,
  input: { currency: string; day: string },
): Promise<OfficialRateView | null> {
  authorize(ctx, READ);
  const from = addDays(input.day, -MAX_AGE_DAYS);
  const rows = await selectOfficialRates(db, from, input.day, input.currency);
  const [row] = latest(rows);
  return row ? officialView(row) : null;
}

/**
 * Reads the last week's days that aren't kept yet, today first. A day that
 * can't be read is reported and tried again by the next run.
 */
export async function syncOfficialRates(
  db: Db,
  ctx: ActorContext,
  deps: { feed: ExchangeRateFeed; now?: () => Date },
): Promise<{ added: number; failed: { day: string; reason: string }[] }> {
  authorize(ctx, MANAGE);
  const at = clock(deps);
  const today = todayInChisinau(at);
  const days = Array.from({ length: FILL_DAYS }, (_, i) => addDays(today, -i));
  const kept = new Set(await selectOfficialDays(db, days.at(-1)!, today));
  let added = 0;
  const failed: { day: string; reason: string }[] = [];
  for (const day of days.filter((d) => !kept.has(d))) {
    let rates;
    try {
      rates = (await deps.feed.ratesOf(day)).filter((r) => isForeignCurrency(r.currency));
      if (rates.length === 0) throw new Error("none of our currencies");
    } catch (error) {
      failed.push({ day, reason: (error as Error).message });
      continue;
    }
    const rows = rates.map((r) => ({ currency: r.currency, day, rate: r.rate, readAt: at }));
    await db.transaction(async (tx) => {
      await insertOfficialRates(tx, rows);
      await recordAudit(tx, ctx, {
        action: "currency.official_rate.read",
        entityType: "exchange_rate",
        entityId: day,
        before: null,
        after: Object.fromEntries(rows.map((r) => [r.currency, r.rate])),
      });
    });
    added += 1;
  }
  return { added, failed };
}

/** Types our bank's rates for a day; typing a day again corrects it. */
export async function setBankRates(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof setBankRatesSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = setBankRatesSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const at = clock(deps);
  const today = todayInChisinau(at);
  if (data.day > today || data.day < addDays(today, -OLDEST_BANK_DAYS)) {
    throw new Conflict("rate_day", [{ path: "day", code: "rate_day" }]);
  }
  await db.transaction(async (tx) => {
    const before = new Map(
      (await selectBankRates(tx, data.day, data.day)).map((r) => [r.currency, r]),
    );
    const typed = data.rates.flatMap(({ currency, buy, sell }) =>
      buy && sell ? [{ currency, buy, sell }] : [],
    );
    for (const r of typed) {
      await upsertBankRate(tx, { ...r, day: data.day, updatedBy: by, updatedAt: at });
    }
    const pair = (r: { buy: string; sell: string }) => ({ buy: r.buy, sell: r.sell });
    await recordAudit(tx, ctx, {
      action: "currency.bank_rate.set",
      entityType: "exchange_rate",
      entityId: data.day,
      before:
        before.size > 0
          ? Object.fromEntries([...before].map(([currency, r]) => [currency, pair(r)]))
          : null,
      after: Object.fromEntries(typed.map((r) => [r.currency, pair(r)])),
    });
  });
}
