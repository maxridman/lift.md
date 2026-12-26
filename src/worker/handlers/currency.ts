import { type ExchangeRateFeed, syncOfficialRates } from "@/modules/currency";
import { systemActor } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";

export const EXCHANGE_RATES = "currency.official-rates";

/**
 * `currency.official-rates` (ADR-107): the National Bank's rates of the last
 * 30 days that aren't kept yet. Fails, so it is tried again, while today's
 * are missing; the days it did read stay.
 */
export function officialRatesHandler(
  db: Db,
  deps: { feed: ExchangeRateFeed },
  now: () => Date = () => new Date(),
) {
  return async () => {
    const worker = systemActor("worker:currency", ["currency.manage"], { requestId: newId() });
    const result = await syncOfficialRates(db, worker, { feed: deps.feed, now });
    if (result.todayMissing) {
      throw new Error(`today's exchange rates not read: ${result.failed[0]!.reason}`);
    }
    return result;
  };
}
