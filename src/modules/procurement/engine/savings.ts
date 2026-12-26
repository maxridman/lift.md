import { roundDiv } from "@/platform/money";

/**
 * What was saved on an ordered item (ADR-109), pure. The item's cost, all
 * extra pieces included, is held against the same need at the reference price:
 * the last order of the same number, else the cheapest Moldovan quote on the
 * same request. Without a reference there is no saving, not a guess.
 */
export const REFERENCE_KINDS = ["previous", "local"] as const;
export type ReferenceKind = (typeof REFERENCE_KINDS)[number];

export interface ReferencePrice {
  kind: ReferenceKind;
  perUnitBani: bigint;
  seller: string;
  /** ISO day of the earlier order; null for a quote on the same request. */
  day: string | null;
}

export type NotCounted = "cost_unknown" | "no_reference";

export type Saving =
  | { counted: false; reason: NotCounted }
  | { counted: true; reference: ReferencePrice; referenceBani: bigint; savedBani: bigint };

export function savingOf(input: {
  neededMilli: bigint;
  /** Delivered, for every piece bought; null while some costs aren't known. */
  costBani: bigint | null;
  previous: ReferencePrice | null;
  local: readonly ReferencePrice[];
}): Saving {
  if (input.costBani === null) return { counted: false, reason: "cost_unknown" };
  const [cheapest] = input.local.toSorted((a, b) =>
    a.perUnitBani === b.perUnitBani ? 0 : a.perUnitBani < b.perUnitBani ? -1 : 1,
  );
  const reference = input.previous ?? cheapest;
  if (!reference) return { counted: false, reason: "no_reference" };
  const referenceBani = roundDiv(reference.perUnitBani * input.neededMilli, 1000n);
  return {
    counted: true,
    reference,
    referenceBani,
    // Below zero when it cost more: that belongs in the sum too.
    savedBani: referenceBani - input.costBani,
  };
}
