import {
  type BankRateFeed,
  type ExchangeRateFeed,
  syncBankRates,
  syncOfficialRates,
} from "@/modules/currency";
import { systemActor } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";

export const EXCHANGE_RATES = "currency.official-rates";
export const BANK_RATES = "currency.bank-rates";
/** Ten past every working hour, Monday to Saturday: the service reads the bank hourly. */
export const BANK_RATES_CRON = "10 9-18 * * 1-6";

const workerActor = () =>
  systemActor("worker:currency", ["currency.manage"], { requestId: newId() });

/**
 * `currency.official-rates` (ADR-107): the National Bank's rates of the last
 * year that aren't kept yet, one request a day of rates. Fails, so it is tried again, while today's
 * are missing; the days it did read stay.
 */
export function officialRatesHandler(
  db: Db,
  deps: { feed: ExchangeRateFeed },
  now: () => Date = () => new Date(),
) {
  return async () => {
    const result = await syncOfficialRates(db, workerActor(), { feed: deps.feed, now });
    if (result.todayMissing) {
      throw new Error(`today's exchange rates not read: ${result.failed[0]!.reason}`);
    }
    return result;
  };
}

/** `currency.bank-rates` (ADR-110): FinComBank's rates of today and of the days missed. */
export function bankRatesHandler(
  db: Db,
  deps: { feed: BankRateFeed },
  now: () => Date = () => new Date(),
) {
  return async () => {
    const result = await syncBankRates(db, workerActor(), { feed: deps.feed, now });
    if (result.todayFailed) throw new Error(`our bank's rates not read: ${result.todayFailed}`);
    return result;
  };
}
