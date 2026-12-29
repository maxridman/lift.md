/**
 * Demo exchange rates (ADR-107): a year of invented National Bank rates and
 * two weeks of bank rates near the real ones of December 2026, so the top bar, the calculator
 * and the history have something to show. Runs once: when any rate exists it
 * changes nothing. It never runs on a live system, whose worker reads the
 * real rates.
 */
import { currentRates, syncBankRates, syncOfficialRates } from "../../src/modules/currency";
import type { UserActor } from "../../src/platform/actor";
import type { Db } from "../../src/platform/db/transaction";

const DAYS = 14;
/** Lei for one unit, in ten-thousandths. */
const BASE = { EUR: 200_812, USD: 188_010, RON: 39_400, CNY: 26_500, GBP: 229_900 };
const text = (e4: number) => (e4 / 10_000).toFixed(4);
/** Slow waves over the year with small daily moves, the same on every run. */
const moved = (e4: number, back: number) =>
  Math.round(e4 * (1 + 0.012 * Math.sin(back / 58) + 0.002 * Math.sin(back / 6)));

export async function seedDemoCurrency(
  db: Db,
  actor: UserActor,
): Promise<{ skipped: boolean; days: number }> {
  const known = await currentRates(db, actor);
  if (known.official.length + known.bank.length > 0) return { skipped: true, days: 0 };
  const back = (day: string) => (Date.parse(known.today) - Date.parse(day)) / 86_400_000;
  const feed = {
    ratesOf: async (day: string) =>
      Object.entries(BASE).map(([currency, e4]) => ({
        currency,
        rate: text(moved(e4, back(day))),
      })),
  };
  await syncOfficialRates(db, actor, { feed });
  const board = (day: string) => ({
    day,
    rates: (["EUR", "USD", "RON"] as const).map((currency) => ({
      currency,
      buy: text(Math.round(moved(BASE[currency], back(day)) * 0.992)),
      sell: text(Math.round(moved(BASE[currency], back(day)) * 1.006)),
    })),
  });
  await syncBankRates(db, actor, {
    feed: {
      latest: async () => board(known.today),
      on: async (day) => (back(day) < DAYS ? board(day) : null),
    },
  });
  return { skipped: false, days: DAYS };
}
