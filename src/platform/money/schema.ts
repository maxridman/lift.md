import { z } from "zod";

/** Money arrives as integer bani (a bigint, a number, or a digit string from JSON). */
export const baniSchema = z
  .union([
    z.bigint().nonnegative().max(999_999_999_999_999n),
    z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    z.string().regex(/^[0-9]{1,15}$/),
  ])
  .transform((v) => BigInt(v));

/**
 * The most one priced line (quantity x unit price) may come to: 10 million
 * lei. Far above any real elevator part or job, and far below what a bigint
 * column holds, so a typo can't overflow a statement total.
 */
export const MAX_LINE_BANI = 1_000_000_000n;

/** True when `quantity` (up to 3 decimals, as text) x `unitPriceBani` stays within MAX_LINE_BANI. */
export function lineWithinLimit(quantity: string, unitPriceBani: bigint): boolean {
  const match = /^([0-9]{1,9})(?:\.([0-9]{1,3}))?$/.exec(quantity.trim());
  if (!match) return true; // the quantity's own rule reports it
  const milli = BigInt(match[1]!) * 1000n + BigInt((match[2] ?? "").padEnd(3, "0"));
  return milli * unitPriceBani <= MAX_LINE_BANI * 1000n;
}
