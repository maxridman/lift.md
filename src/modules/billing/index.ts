/** The billing module's public API (docs/ARCHITECTURE.md section 4.2). */
export { createVatRule, isLockedFrom, listVatRules, type VatRule } from "./service/vat-rules";
export {
  GENERATE_SUBSCRIBER,
  type GenerationResult,
  generatePeriod,
  PERIOD_GENERATION_REQUESTED,
  REFRESH_SUBSCRIBER,
  refreshAfterChange,
  requestPeriodGeneration,
} from "./service/generate";
export { getPeriodChecklist } from "./service/checklist";
export {
  getStatement,
  listMonthStatements,
  listPeriods,
  type PeriodSummary,
  type StatementDetail,
  type StatementLineView,
  type StatementReviewRow,
} from "./service/statements";
export type { AffectedKey } from "./db/statements";
export * from "./schemas";
