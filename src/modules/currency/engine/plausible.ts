import { parseRateE6 } from "@/platform/money";

/**
 * A bank's rate is within a few percent of the official one. The euro and the
 * dollar are 6 to 7 % apart, so 5 % also catches one written as the other.
 */
const MAX_AWAY_PERCENT = 5n;

/** Whether both of a bank's rates are usable and within 5 % of the National Bank's. */
export function nearOfficial(bank: { buy: string; sell: string }, official: string): boolean {
  const [buy, sell, o] = [bank.buy, bank.sell, official].map((r) => parseRateE6(r));
  if (!buy || !sell || !o || buy > sell) return false;
  const low = o * (100n - MAX_AWAY_PERCENT);
  const high = o * (100n + MAX_AWAY_PERCENT);
  return buy * 100n >= low && sell * 100n <= high;
}
