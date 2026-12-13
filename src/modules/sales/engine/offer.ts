import { quantityMilli, roundDiv } from "@/platform/money/arith";

/**
 * Offer pricing (pure, M6 phase 4, ADR-059). Each line is quantity x unit
 * price, rounded half away from zero to whole bani; VAT is per line from one
 * rule (the building type's `project_work` rule on the pricing day), as
 * billing does it (ADR-049). Totals are the sums of the lines.
 */
export const VAT_TREATMENTS = ["standard", "reduced", "zero", "exempt"] as const;
export type VatTreatment = (typeof VAT_TREATMENTS)[number];

export interface OfferVat {
  ruleId: string;
  treatment: VatTreatment;
  rateBp: number;
}

export interface OfferLineInput {
  description: string;
  /** Up to 3 decimals, as text (never a float). */
  quantity: string;
  unit: string;
  unitPriceBani: bigint;
}

export interface PricedLine extends OfferLineInput {
  position: number;
  netBani: bigint;
  vatRuleId: string;
  vatTreatment: VatTreatment;
  vatRateBp: number;
  vatBani: bigint;
}

export interface PricedOffer {
  lines: PricedLine[];
  netBani: bigint;
  vatBani: bigint;
  grossBani: bigint;
}

/** The most an offer may come to: 100 million lei (far above any real installation). */
export const MAX_OFFER_BANI = 10_000_000_000n;

export function priceOffer(lines: readonly OfferLineInput[], vat: OfferVat): PricedOffer {
  const exempt = vat.treatment === "exempt" || vat.treatment === "zero";
  const rateBp = exempt ? 0 : vat.rateBp;
  if (!Number.isInteger(rateBp) || rateBp < 0 || rateBp > 10_000) {
    throw new RangeError("bad VAT rate");
  }
  const priced = lines.map((line, position) => {
    if (line.unitPriceBani < 0n) throw new RangeError("negative price");
    const netBani = roundDiv(quantityMilli(line.quantity) * line.unitPriceBani, 1000n);
    const vatBani = exempt ? 0n : roundDiv(netBani * BigInt(rateBp), 10_000n);
    return {
      ...line,
      position,
      netBani,
      vatRuleId: vat.ruleId,
      vatTreatment: vat.treatment,
      vatRateBp: rateBp,
      vatBani,
    };
  });
  const netBani = priced.reduce((sum, l) => sum + l.netBani, 0n);
  const vatBani = priced.reduce((sum, l) => sum + l.vatBani, 0n);
  const grossBani = netBani + vatBani;
  if (grossBani > MAX_OFFER_BANI) throw new RangeError("offer_too_large");
  return { lines: priced, netBani, vatBani, grossBani };
}
