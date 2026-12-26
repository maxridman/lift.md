import { roundDiv } from "@/platform/money";

/**
 * What a supplier's quote costs once the goods are in Chisinau, in bani
 * (ADR-106). Pure and exact: whole minor units, one rounding per step. An
 * unknown cost is named in `missing` and left out, so the total is then the
 * least it can be, never a figure to rank.
 */
export const SUPPLY_TYPES = ["import", "domestic"] as const;
export type SupplyType = (typeof SUPPLY_TYPES)[number];

/** How a price relates to VAT. Import VAT is always added at the border. */
export const VAT_MODES = ["included", "added", "none"] as const;
export type VatMode = (typeof VAT_MODES)[number];

/** Where the goods are made: duty can depend on it (trade agreements). */
export const ORIGINS = ["china", "eu", "turkey", "other"] as const;
export type Origin = (typeof ORIGINS)[number];

export const CURRENCIES = ["CNY", "EUR", "GBP", "MDL", "RON", "TRY", "USD"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const CONDITIONS = ["new_original", "new_compatible", "refurbished", "unknown"] as const;
export type Condition = (typeof CONDITIONS)[number];

export const RATE_KINDS = ["duty", "procedure_fee", "vat"] as const;
export type RateKind = (typeof RATE_KINDS)[number];

export const COST_PARTS = [
  "toBorder",
  "insurance",
  "duty",
  "procedureFee",
  "inland",
  "broker",
  "bank",
] as const;
export type CostPart = (typeof COST_PARTS)[number];

const RATE_SCALE = 1_000_000n;
const BP = 10_000n;

export interface LandedLineInput {
  id: string;
  /** Pieces bought (a minimum order may be more than is needed), in thousandths. */
  boughtMilli: bigint;
  /** In minor units of the quote's currency. */
  unitPriceMinor: bigint;
  /** null = the duty rate isn't known. */
  dutyBp: number | null;
}

export interface LandedInput {
  supply: SupplyType;
  vatMode: VatMode;
  /** Lei for one unit of the quote's currency, in millionths. */
  rateE6: bigint;
  vatBp: number;
  procedureFeeBp: number | null;
  /** In the quote's currency; null = unknown, 0 = none or already in the price. */
  toBorderMinor: bigint | null;
  insuranceMinor: bigint | null;
  /** In bani; null = unknown. */
  inlandBani: bigint | null;
  brokerBani: bigint | null;
  bankBani: bigint | null;
  lines: readonly LandedLineInput[];
}

export interface LandedCost {
  goodsBani: bigint;
  /** 0 for a Moldovan supplier. */
  customsBani: bigint;
  dutyBani: bigint;
  feeBani: bigint;
  vatBani: bigint;
  /** Everything except VAT. */
  netBani: bigint;
  totalBani: bigint;
  /** Costs nobody has filled in yet: the total is then only a minimum. */
  missing: CostPart[];
  lines: { id: string; totalBani: bigint; perUnitBani: bigint }[];
}

const sum = (values: readonly bigint[]) => values.reduce((a, b) => a + b, 0n);
const share = (amount: bigint, bp: number) => roundDiv(amount * BigInt(bp), BP);

/** Minor units of a currency into bani at `rateE6`. */
export function toBani(minor: bigint, rateE6: bigint): bigint {
  return roundDiv(minor * rateE6, RATE_SCALE);
}

/** "17.2345" -> 17234500n; null unless it is above 0 with at most 6 decimals. */
export function parseRateE6(text: string): bigint | null {
  const match = /^([0-9]{1,6})(?:[.,]([0-9]{1,6}))?$/.exec(text.trim());
  if (!match) return null;
  const e6 = BigInt(match[1]!) * RATE_SCALE + BigInt((match[2] ?? "").padEnd(6, "0"));
  return e6 > 0n ? e6 : null;
}

/** Splits an amount by weight; the parts always add up to it (equal parts when nothing weighs). */
export function allocate(amount: bigint, weights: readonly bigint[]): bigint[] {
  const total = sum(weights);
  const w = total === 0n ? weights.map(() => 1n) : weights;
  const whole = total === 0n ? BigInt(weights.length) : total;
  const parts = w.map((x) => (amount * x) / whole);
  // The remaining bani go one each to the largest remainders, the first line winning a tie.
  const order = w
    .map((x, i) => ({ i, rest: (amount * x) % whole }))
    .sort((a, b) => (a.rest === b.rest ? a.i - b.i : a.rest > b.rest ? -1 : 1));
  const left = Number(amount - sum(parts));
  const extra = new Set(order.slice(0, left).map((o) => o.i));
  return parts.map((p, i) => (extra.has(i) ? p + 1n : p));
}

function domesticCost(
  input: LandedInput,
  goods: readonly bigint[],
  inland: bigint,
  missing: CostPart[],
): LandedCost {
  const goodsBani = sum(goods);
  const gross = goodsBani + inland;
  const vatBani =
    input.vatMode === "none"
      ? 0n
      : input.vatMode === "added"
        ? share(gross, input.vatBp)
        : roundDiv(gross * BigInt(input.vatBp), BP + BigInt(input.vatBp));
  const totalBani = input.vatMode === "added" ? gross + vatBani : gross;
  return {
    goodsBani,
    customsBani: 0n,
    dutyBani: 0n,
    feeBani: 0n,
    vatBani,
    netBani: totalBani - vatBani,
    totalBani,
    missing,
    lines: perLine(input.lines, allocate(totalBani, goods)),
  };
}

export function landedCost(input: LandedInput): LandedCost {
  const missing: CostPart[] = [];
  const known = (part: CostPart, value: bigint | null): bigint => {
    if (value === null) missing.push(part);
    return value ?? 0n;
  };
  const goods = input.lines.map((l) =>
    toBani(roundDiv(l.unitPriceMinor * l.boughtMilli, 1000n), input.rateE6),
  );
  if (input.supply === "domestic") {
    return domesticCost(input, goods, known("inland", input.inlandBani), missing);
  }

  const freight =
    toBani(known("toBorder", input.toBorderMinor), input.rateE6) +
    toBani(known("insurance", input.insuranceMinor), input.rateE6);
  const customs = allocate(freight, goods).map((f, i) => f + goods[i]!);
  const customsBani = sum(customs);
  if (input.lines.some((l) => l.dutyBp === null)) missing.push("duty");
  const duty = input.lines.map((l, i) => share(customs[i]!, l.dutyBp ?? 0));
  const dutyBani = sum(duty);
  if (input.procedureFeeBp === null) missing.push("procedureFee");
  const feeBani = share(customsBani, input.procedureFeeBp ?? 0);
  const vatBani = share(customsBani + dutyBani + feeBani, input.vatBp);
  const local =
    known("inland", input.inlandBani) +
    known("broker", input.brokerBani) +
    known("bank", input.bankBani);
  const netBani = customsBani + dutyBani + feeBani + local;
  // Local costs follow the goods' value; the fee and VAT follow what they were charged on.
  const fees = allocate(feeBani, customs);
  const taxed = customs.map((c, i) => c + duty[i]! + fees[i]!);
  const vat = allocate(vatBani, taxed);
  const locals = allocate(local, goods);
  return {
    goodsBani: sum(goods),
    customsBani,
    dutyBani,
    feeBani,
    vatBani,
    netBani,
    totalBani: netBani + vatBani,
    missing,
    lines: perLine(
      input.lines,
      taxed.map((t, i) => t + vat[i]! + locals[i]!),
    ),
  };
}

function perLine(
  lines: readonly LandedLineInput[],
  totals: readonly bigint[],
): LandedCost["lines"] {
  return lines.map((l, i) => ({
    id: l.id,
    totalBani: totals[i]!,
    perUnitBani: roundDiv(totals[i]! * 1000n, l.boughtMilli),
  }));
}

/**
 * The cheapest quotes (several on a tie). Only quotes with every cost known
 * and every line covered are ranked, and one alone has nothing to beat.
 */
export function cheapestQuotes(
  quotes: readonly { id: string; totalBani: bigint; complete: boolean; coversAll: boolean }[],
): Set<string> {
  const ranked = quotes.filter((q) => q.complete && q.coversAll);
  if (ranked.length < 2) return new Set();
  const least = ranked.reduce((m, q) => (q.totalBani < m ? q.totalBani : m), ranked[0]!.totalBani);
  return new Set(ranked.filter((q) => q.totalBani === least).map((q) => q.id));
}

export interface DatedRate {
  /** The first digits of a tariff code; null for rates without one. */
  tariffCode: string | null;
  origin: string | null;
  /** ISO day. */
  effectiveFrom: string;
  rateBp: number;
}

/**
 * The duty rate in force: the origin's own rate before a general one (a
 * trade agreement), then the longest matching code, then the latest day.
 */
export function pickRate(
  rates: readonly DatedRate[],
  want: { tariffCode: string | null; origin: string | null; on: string },
): number | null {
  const { tariffCode } = want;
  if (!tariffCode) return null;
  const [best] = rates
    .filter(
      (r) =>
        r.tariffCode !== null &&
        tariffCode.startsWith(r.tariffCode) &&
        r.effectiveFrom <= want.on &&
        (r.origin === null || r.origin === want.origin),
    )
    .sort(
      (a, b) =>
        Number(b.origin !== null) - Number(a.origin !== null) ||
        b.tariffCode!.length - a.tariffCode!.length ||
        (a.effectiveFrom < b.effectiveFrom ? 1 : -1),
    );
  return best?.rateBp ?? null;
}

/** The latest rate in force that depends on nothing but the day (procedure fee, import VAT). */
export function rateOn(rates: readonly DatedRate[], on: string): number | null {
  const [best] = rates
    .filter((r) => r.effectiveFrom <= on)
    .sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1));
  return best?.rateBp ?? null;
}
