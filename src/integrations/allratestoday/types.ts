/** The port as this adapter sees it; `BankRateFeed` of the currency module has the same shape. */
export interface BankRatePair {
  currency: string;
  /** Lei for one unit, as decimal text: the bank buys, the bank sells. */
  buy: string;
  sell: string;
}

export interface BankBoard {
  /** The day (Chisinau) the board was seen on the bank's site. */
  day: string;
  rates: BankRatePair[];
}

export interface BankRateFeed {
  latest(): Promise<BankBoard>;
  on(day: string): Promise<BankBoard | null>;
}
