/** The currency module's public API (ADR-107, docs/ARCHITECTURE.md section 4.2). */
export { FOREIGN_CURRENCIES, type ForeignCurrency, isForeignCurrency } from "./engine/currencies";
export type { ExchangeRateFeed, OfficialRate } from "./ports";
export { setBankRatesSchema } from "./schemas";
export {
  type BankRateView,
  currentRates,
  type CurrentRates,
  officialRateOn,
  type OfficialRateView,
  type RateDay,
  rateHistory,
  setBankRates,
  syncOfficialRates,
} from "./service/rates";
