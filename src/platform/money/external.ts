/**
 * Amounts that arrive as JSON numbers from outside systems (MTender's OCDS
 * `amount`, ADR-095). The number's shortest decimal form is read as text, so
 * no float arithmetic happens; more than two decimals round half up.
 */
import { roundDiv } from "./arith";

const DECIMAL = /^([0-9]+)(?:\.([0-9]+))?$/;
/** Above this a JSON number is no longer an exact amount in lei. */
const MAX_WHOLE_DIGITS = 15;

/** 141197.64 -> 14119764n; null for negative, non-finite or absurd values. */
export function baniFromExternalAmount(amount: number): bigint | null {
  if (!Number.isFinite(amount) || amount < 0) return null;
  const match = DECIMAL.exec(String(amount));
  if (!match) return null;
  const [, whole = "0", fraction = ""] = match;
  if (whole.length > MAX_WHOLE_DIGITS) return null;
  if (fraction.length <= 2) return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  const scale = 10n ** BigInt(fraction.length - 2);
  return roundDiv(BigInt(whole + fraction), scale);
}
