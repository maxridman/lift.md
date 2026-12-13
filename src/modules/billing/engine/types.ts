/**
 * The billing engine's contract (docs/ARCHITECTURE.md section 5.1). Pure
 * data: the service layer loads it, the engine computes, the service
 * persists. Money is integer bani; dates are 'YYYY-MM-DD'; ranges are
 * half-open [from, to), `to: null` meaning open-ended.
 */
export const ENGINE_VERSION = "billing-engine@1" as const;
export type EngineVersion = typeof ENGINE_VERSION;

import type { DateRange, IsoDate } from "@/platform/calc/days";

export type { DateRange, IsoDate };
export type Bani = bigint;

export type BuildingType = "residential" | "commercial";
export type LineKind = "service_fee" | "spare_part" | "manual";
export type VatTreatment = "standard" | "reduced" | "zero" | "exempt";

export type IdlePolicy =
  | { kind: "pro_rata_calendar_days" }
  | { kind: "fixed_per_idle_day"; perDayBani: Bani }
  | { kind: "waive_if_idle_at_least"; thresholdDays: number }
  | { kind: "no_adjustment" };

export interface StatementUnit {
  contractUnitId: string;
  elevatorId: string;
  elevatorCode: string;
  building: { id: string; type: BuildingType; address: string };
  coverage: DateRange;
  /** The fee version effective on day 1 of the month. */
  monthlyFeeBani: Bani;
  descriptionRo: string;
}

export interface StatementIdlePeriod {
  id: string;
  elevatorId: string;
  /** [first idle day, return-to-service day); confirmed and fee-affecting only. */
  range: DateRange;
}

export interface StatementPart {
  id: string;
  elevatorId: string;
  installedOn: IsoDate;
  name: string;
  /** Up to 3 decimals, as text (never a float). */
  quantity: string;
  unit: string;
  unitPriceBani: Bani;
}

/**
 * A line the accountant added by hand, with a reason (M2 phase 9,
 * `billing.statement.manual_line`), for work on one of the contract's
 * elevators. Priced like a part; VAT by the `manual` rule of its building.
 */
export interface StatementManualCharge {
  id: string;
  elevatorId: string;
  description: string;
  /** Up to 3 decimals, as text (never a float). */
  quantity: string;
  unit: string;
  unitPriceBani: Bani;
}

export interface VatRuleInput {
  id: string;
  buildingType: BuildingType;
  lineKind: LineKind;
  treatment: VatTreatment;
  rateBp: number;
  effective: DateRange;
}

export interface StatementInput {
  engineVersion: EngineVersion;
  /** Calendar month, Europe/Chisinau. */
  period: { year: number; month: number };
  contract: { id: string; number: string; validity: DateRange; idlePolicy: IdlePolicy };
  units: StatementUnit[];
  idlePeriods: StatementIdlePeriod[];
  /** Approved, billable parts billed in this month. */
  spareParts: StatementPart[];
  /**
   * Manual lines of this month. Left out (not empty) when there are none,
   * so the inputs hash of statements without them never changes.
   */
  manualCharges?: StatementManualCharge[];
  vatRules: VatRuleInput[];
}

export interface FeeCalculation {
  kind: "service_fee";
  daysInMonth: number;
  coveredDays: number;
  idleDays: number;
  billableDays: number;
  monthlyFeeBani: string;
  baseFeeBani: string;
  policy: IdlePolicy["kind"];
  /** The idle periods that took days, with their days in this month (for the PDF). */
  idle: { id: string; from: IsoDate; to: IsoDate; days: number }[];
}

export interface PartCalculation {
  kind: "spare_part" | "manual";
  quantityMilli: string;
}

export interface StatementLineDraft {
  lineNo: number;
  kind: LineKind;
  sourceType: "contract_unit" | "spare_part_charge" | "manual_charge";
  sourceId: string;
  elevatorId: string;
  elevatorCode: string;
  buildingId: string;
  description: string;
  /** Normalised to 3 decimals, e.g. "1.000". */
  quantity: string;
  unit: string;
  unitPriceBani: Bani;
  netBani: Bani;
  /** Null when no rule matches: the NO_VAT_RULE warning blocks approval. */
  vatRuleId: string | null;
  vatTreatment: VatTreatment | null;
  vatRateBp: number;
  vatBani: Bani;
  totalBani: Bani;
  calculation: FeeCalculation | PartCalculation;
}

export type WarningCode = "NO_VAT_RULE" | "ZERO_FEE" | "FULLY_IDLE" | "IDLE_OUTSIDE_COVERAGE";

export interface StatementResult {
  engineVersion: EngineVersion;
  /** Fees by elevator code, then parts by date, then manual lines. */
  lines: StatementLineDraft[];
  netBani: Bani;
  vatBani: Bani;
  totalBani: Bani;
  /** sha256 of the canonical input (sorted keys, arrays sorted by id). */
  inputsHash: string;
  warnings: { code: WarningCode; ref: string }[];
}
