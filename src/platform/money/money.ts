/**
 * Money helpers (ADR-003, ADR-026). Amounts are integer bani (1 MDL = 100 bani)
 * as bigint; no floats ever touch an amount. Display follows Moldovan
 * conventions in every UI language: "1 234,56 lei" with no-break spaces.
 */
const NBSP = " ";
const MINUS = "−";
export const CURRENCY_SUFFIX = "lei";

export type Bani = bigint;

export type MoneyFormatOptions = {
  /** `auto`: minus for negatives; `exceptZero`: also a plus for positives. */
  signDisplay?: "auto" | "exceptZero";
};

function toBani(value: bigint | number): bigint {
  if (typeof value === "bigint") return value;
  if (!Number.isSafeInteger(value)) throw new RangeError("bani must be an integer");
  return BigInt(value);
}

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}

function sign(negative: boolean, isZero: boolean, display: MoneyFormatOptions["signDisplay"]) {
  if (negative) return MINUS;
  if (display === "exceptZero" && !isZero) return "+";
  return "";
}

/** "1 234,56" — amount without currency. */
export function formatAmount(value: bigint | number, options: MoneyFormatOptions = {}): string {
  const bani = toBani(value);
  const negative = bani < 0n;
  const absolute = negative ? -bani : bani;
  const lei = absolute / 100n;
  const cents = (absolute % 100n).toString().padStart(2, "0");
  return `${sign(negative, bani === 0n, options.signDisplay)}${groupThousands(lei.toString())},${cents}`;
}

/** "1234.56": plain decimal lei for machine formats (e-Factura XML, exports). */
export function toDecimalLei(value: bigint | number): string {
  const bani = toBani(value);
  const negative = bani < 0n;
  const absolute = negative ? -bani : bani;
  const cents = (absolute % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${absolute / 100n}.${cents}`;
}

/** "1 234,56 lei". */
export function formatMoney(value: bigint | number, options: MoneyFormatOptions = {}): string {
  return `${formatAmount(value, options)}${NBSP}${CURRENCY_SUFFIX}`;
}

const AMOUNT_PATTERN = /^(\d{1,3}(?:[   ]\d{3})+|\d+)(?:[.,](\d{1,2}))?$/;

/**
 * Parses user input into bani. Accepts "1 234,56", "1234.56", "-12,3",
 * an optional "lei"/"MDL" suffix. Returns null for anything ambiguous, such as
 * "1,234" or "1.234,56", rather than guessing.
 */
export function parseMoney(input: string): bigint | null {
  let text = input.trim().replace(/\s*(lei|mdl)$/i, "");
  let negative = false;
  if (text.startsWith("-") || text.startsWith(MINUS)) {
    negative = true;
    text = text.slice(1);
  }
  const match = AMOUNT_PATTERN.exec(text);
  if (!match?.[1]) return null;
  const whole = BigInt(match[1].replace(/[   ]/g, ""));
  const fraction = BigInt((match[2] ?? "").padEnd(2, "0") || "0");
  const bani = whole * 100n + fraction;
  return negative ? -bani : bani;
}

/** Plain number with Moldovan grouping, for quantities and counts. */
export function formatNumber(value: number, options: { fractionDigits?: number } = {}): string {
  const digits = options.fractionDigits ?? 0;
  const negative = value < 0;
  const [whole = "0", fraction] = Math.abs(value).toFixed(digits).split(".");
  const body = fraction ? `${groupThousands(whole)},${fraction}` : groupThousands(whole);
  return negative ? `${MINUS}${body}` : body;
}

/** Basis points (2000 = 20%) as "20 %"; at most two decimals, trailing zeros dropped. */
export function formatPercentBp(basisPoints: number): string {
  const percent = (basisPoints / 100).toFixed(2).replace(/\.?0+$/, "");
  return `${percent.replace(".", ",")}${NBSP}%`;
}
