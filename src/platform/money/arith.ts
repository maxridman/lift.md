/**
 * Exact integer arithmetic for amounts and quantities: bigint only, no floats
 * (docs/ARCHITECTURE.md section 5.2). Shared by the billing and sales engines.
 */

/** a / b rounded half away from zero, for a >= 0 and b > 0. */
export function roundDiv(a: bigint, b: bigint): bigint {
  if (a < 0n || b <= 0n) throw new RangeError(`roundDiv needs a >= 0 and b > 0 (got ${a}, ${b})`);
  return (2n * a + b) / (2n * b);
}

const QUANTITY = /^([0-9]{1,9})(?:\.([0-9]{1,3}))?$/;

/** "2.5" -> 2500n (thousandths), exactly. */
export function quantityMilli(quantity: string): bigint {
  const match = QUANTITY.exec(quantity);
  if (!match) throw new RangeError(`bad quantity ${JSON.stringify(quantity)}`);
  const [, whole, fraction = ""] = match;
  return BigInt(whole!) * 1000n + BigInt(fraction.padEnd(3, "0"));
}

/** 2500n -> "2.500". */
export function formatMilli(milli: bigint): string {
  const whole = milli / 1000n;
  const fraction = (milli % 1000n).toString().padStart(3, "0");
  return `${whole}.${fraction}`;
}
