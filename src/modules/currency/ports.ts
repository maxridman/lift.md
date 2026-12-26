/** Lei for one unit of a currency, with six decimals. */
export interface OfficialRate {
  currency: string;
  rate: string;
}

/** Lei for one unit, as decimal text: the bank buys, the bank sells. */
export interface BankRatePair {
  currency: string;
  buy: string;
  sell: string;
}

export interface BankBoard {
  /** The day (Chisinau) the board was seen on the bank's site. */
  day: string;
  rates: readonly BankRatePair[];
}

/**
 * Our bank's rates read by a service (ADR-110). The adapter lives in
 * src/integrations/allratestoday and is used only by the worker.
 */
export interface BankRateFeed {
  /** The board as it is now. Throws when it can't be read. */
  latest(): Promise<BankBoard>;
  /** The board of a past day, or of the nearest day before it; null when none is kept. */
  on(day: string): Promise<BankBoard | null>;
}

/**
 * The National Bank's official exchange rates (ADR-107). The adapter lives in
 * src/integrations/bnm and is used only by the worker.
 */
export interface ExchangeRateFeed {
  /** The rates of one day (`YYYY-MM-DD`). Throws when they can't be read. */
  ratesOf(day: string): Promise<readonly OfficialRate[]>;
}
