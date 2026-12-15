import { roundDiv } from "./arith";
import { canonicalJson, sha256Hex } from "./canonical";
import { dayNumber, toIso } from "./days";
import type { Bani, IsoDate, VatTreatment } from "./types";

/**
 * Statements of works for sales-contract payment milestones (M8, ADR-061).
 * A milestone's amount is gross (milestones add up to the offer's total
 * with VAT), so VAT is split out of it, never added on top. Pure: the
 * service loads the inputs and persists the result.
 */
export const MILESTONE_ENGINE_VERSION = "billing-milestone@1" as const;

export interface MilestoneStatementInput {
  milestoneId: string;
  /** The milestone's label as the offer named it ("Avans la semnare"). */
  label: string;
  /** The registered contract's number. */
  contractNumber: string;
  /** The approved offer's number; null for a sales contract made by hand (ADR-082). */
  offerNumber: string | null;
  grossBani: Bani;
  /** The `project_work` VAT rule for the building type on the issue date. */
  vat: { ruleId: string; treatment: VatTreatment; rateBp: number };
  issueDate: IsoDate;
  paymentTermsDays: number;
}

export interface MilestoneLine {
  kind: "project_work";
  description: string;
  quantity: "1";
  unit: "serv.";
  unitPriceBani: Bani;
  netBani: Bani;
  vatRuleId: string;
  vatTreatment: VatTreatment;
  vatRateBp: number;
  vatBani: Bani;
  grossBani: Bani;
}

export interface MilestoneStatementResult {
  engineVersion: typeof MILESTONE_ENGINE_VERSION;
  inputsHash: string;
  line: MilestoneLine;
  totals: { netBani: Bani; vatBani: Bani; grossBani: Bani };
  dueDate: IsoDate;
}

/** net = gross / (1 + rate), rounded half up; VAT is the rest, so they add up exactly. */
export function splitGross(grossBani: Bani, rateBp: number): { netBani: Bani; vatBani: Bani } {
  if (grossBani <= 0n) throw new RangeError("a milestone amount must be positive");
  if (!Number.isInteger(rateBp) || rateBp < 0 || rateBp > 10_000) {
    throw new RangeError(`bad VAT rate ${rateBp}`);
  }
  const netBani = roundDiv(grossBani * 10_000n, 10_000n + BigInt(rateBp));
  return { netBani, vatBani: grossBani - netBani };
}

export function computeMilestoneStatement(
  input: MilestoneStatementInput,
): MilestoneStatementResult {
  if (!Number.isInteger(input.paymentTermsDays) || input.paymentTermsDays < 0) {
    throw new RangeError(`bad payment terms ${input.paymentTermsDays}`);
  }
  const dueDate = toIso(dayNumber(input.issueDate) + input.paymentTermsDays);
  const rateBp =
    input.vat.treatment === "exempt" || input.vat.treatment === "zero" ? 0 : input.vat.rateBp;
  const { netBani, vatBani } = splitGross(input.grossBani, rateBp);
  return {
    engineVersion: MILESTONE_ENGINE_VERSION,
    inputsHash: sha256Hex(canonicalJson({ engine: MILESTONE_ENGINE_VERSION, input })),
    line: {
      kind: "project_work",
      description: input.offerNumber
        ? `${input.label}, contract ${input.contractNumber} (${input.offerNumber})`
        : `${input.label}, contract ${input.contractNumber}`,
      quantity: "1",
      unit: "serv.",
      unitPriceBani: netBani,
      netBani,
      vatRuleId: input.vat.ruleId,
      vatTreatment: input.vat.treatment,
      vatRateBp: rateBp,
      vatBani,
      grossBani: input.grossBani,
    },
    totals: { netBani, vatBani, grossBani: input.grossBani },
    dueDate,
  };
}
