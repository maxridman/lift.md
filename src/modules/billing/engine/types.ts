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
  /** The fee version effective on day 1 of the month (of its last covered month, in a quarter). */
  monthlyFeeBani: Bani;
  /**
   * The fee of each covered month of a statement over several months
   * (ADR-113), by the month's first day; left out for a single month.
   */
  monthlyFees?: { month: IsoDate; feeBani: Bani }[];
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
  /**
   * First day of the month it bills in, when that is not the install month: it
   * was approved after that month closed. Left out otherwise.
   */
  billedIn?: IsoDate;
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

/**
 * The amount the accountant set by hand for one unit's fee line in this
 * month only (ADR-104). It replaces the computed net amount as it is: stopped
 * days and partial coverage no longer change it. VAT is computed on it.
 */
export interface StatementFeeOverride {
  id: string;
  contractUnitId: string;
  amountBani: Bani;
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
  /** Calendar month, Europe/Chisinau; the last one when `periodFrom` is set. */
  period: { year: number; month: number };
  /**
   * The first month of a statement over several months (a quarter, ADR-113).
   * Left out for a single month, so the inputs hash of those never changes.
   */
  periodFrom?: { year: number; month: number };
  contract: { id: string; number: string; validity: DateRange; idlePolicy: IdlePolicy };
  units: StatementUnit[];
  idlePeriods: StatementIdlePeriod[];
  /** Approved, billable parts billed in the statement's months. */
  spareParts: StatementPart[];
  /**
   * Manual lines of this month. Left out (not empty) when there are none,
   * so the inputs hash of statements without them never changes.
   */
  manualCharges?: StatementManualCharge[];
  /** Amounts set by hand; left out (not empty) when there are none, like `manualCharges`. */
  feeOverrides?: StatementFeeOverride[];
  vatRules: VatRuleInput[];
}

/** One month of a fee line that covers several (ADR-113). */
export interface FeeMonth {
  /** The month's first day. */
  month: IsoDate;
  daysInMonth: number;
  coveredDays: number;
  idleDays: number;
  billableDays: number;
  monthlyFeeBani: string;
  baseFeeBani: string;
  netBani: string;
}

/** Over several months the days and the base fee are sums; `months` has each one. */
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
  /** Each covered month, on a statement over several months. */
  months?: FeeMonth[];
  /** Present when the line's amount was set by hand: what the engine computed instead. */
  override?: { id: string; computedBani: string };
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
