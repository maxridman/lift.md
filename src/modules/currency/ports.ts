/** Lei for one unit of a currency, with six decimals. */
export interface OfficialRate {
  currency: string;
  rate: string;
}

/**
 * The National Bank's official exchange rates (ADR-107). The adapter lives in
 * src/integrations/bnm and is used only by the worker.
 */
export interface ExchangeRateFeed {
  /** The rates of one day (`YYYY-MM-DD`). Throws when they can't be read. */
  ratesOf(day: string): Promise<readonly OfficialRate[]>;
}
