import { roundDiv } from "./arith";

/** Exchange rates are lei for one unit of a currency, in millionths. */
const RATE_SCALE = 1_000_000n;

/** Minor units of a currency into bani at `rateE6`. */
export function toBani(minor: bigint, rateE6: bigint): bigint {
  return roundDiv(minor * rateE6, RATE_SCALE);
}

/** Bani into minor units of a currency at `rateE6`. */
export function fromBani(bani: bigint, rateE6: bigint): bigint {
  return roundDiv(bani * RATE_SCALE, rateE6);
}

/** "17.2345" -> 17234500n; null unless it is above 0 with at most 6 decimals. */
export function parseRateE6(text: string): bigint | null {
  const match = /^([0-9]{1,6})(?:[.,]([0-9]{1,6}))?$/.exec(text.trim());
  if (!match) return null;
  const e6 = BigInt(match[1]!) * RATE_SCALE + BigInt((match[2] ?? "").padEnd(6, "0"));
  return e6 > 0n ? e6 : null;
}
