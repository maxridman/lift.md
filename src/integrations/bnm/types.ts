/** The port as this adapter sees it; `ExchangeRateFeed` of the currency module has the same shape. */
export interface OfficialRate {
  currency: string;
  /** Lei for one unit, six decimals. */
  rate: string;
}

export interface ExchangeRateFeed {
  /** The official rates that hold on this day (ISO date). */
  ratesOf(day: string): Promise<OfficialRate[]>;
}
