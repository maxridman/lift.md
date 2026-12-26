/** The currencies whose rates are kept and shown, the everyday ones first. */
export const FOREIGN_CURRENCIES = ["EUR", "USD", "RON", "CNY", "GBP", "TRY"] as const;
export type ForeignCurrency = (typeof FOREIGN_CURRENCIES)[number];

export const isForeignCurrency = (code: string): code is ForeignCurrency =>
  (FOREIGN_CURRENCIES as readonly string[]).includes(code);
