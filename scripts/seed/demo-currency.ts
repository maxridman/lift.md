/**
 * Demo exchange rates (ADR-107): two weeks of invented National Bank and bank
 * rates near the real ones of December 2026, so the top bar, the calculator
 * and the history have something to show. Runs once: when any rate exists it
 * changes nothing. It never runs on a live system, whose worker reads the
 * real rates.
 */
import { currentRates, setBankRates, syncOfficialRates } from "../../src/modules/currency";
import type { UserActor } from "../../src/platform/actor";
import { addDays, todayInChisinau } from "../../src/platform/dates";
import type { Db } from "../../src/platform/db/transaction";

const DAYS = 14;
/** Lei for one unit, in ten-thousandths. */
const BASE = { EUR: 200_812, USD: 188_010, RON: 39_400, CNY: 26_500, GBP: 229_900 };
const text = (e4: number) => (e4 / 10_000).toFixed(4);
/** A small daily move, the same on every run. */
const moved = (e4: number, back: number) => Math.round(e4 * (1 + ((back % 5) - 2) / 1_000));

export async function seedDemoCurrency(
  db: Db,
  actor: UserActor,
): Promise<{ skipped: boolean; days: number }> {
  const known = await currentRates(db, actor);
  if (known.official.length + known.bank.length > 0) return { skipped: true, days: 0 };
  const back = (day: string) =>
    Array.from({ length: DAYS }, (_, i) => i).find((i) => addDays(known.today, -i) === day) ?? 0;
  const feed = {
    ratesOf: async (day: string) =>
      Object.entries(BASE).map(([currency, e4]) => ({
        currency,
        rate: text(moved(e4, back(day))),
      })),
  };
  // A run reads a week, so the week before is read as of its last day.
  for (const shift of [7, 0]) {
    const at = new Date(Date.now() - shift * 86_400_000);
    await syncOfficialRates(db, actor, { feed, now: () => at });
  }
  for (let i = DAYS - 1; i >= 0; i -= 1) {
    await setBankRates(db, actor, {
      day: addDays(todayInChisinau(new Date()), -i),
      rates: (["EUR", "USD", "RON"] as const).map((currency) => ({
        currency,
        buy: text(Math.round(moved(BASE[currency], i) * 0.992)),
        sell: text(Math.round(moved(BASE[currency], i) * 1.006)),
      })),
    });
  }
  return { skipped: false, days: DAYS };
}
