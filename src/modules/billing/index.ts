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
export {
  type ApprovalResult,
  approveStatements,
  type DocumentSnapshot,
  RENDER_PDF_SUBSCRIBER,
  STATEMENT_APPROVED,
} from "./service/approve";
export { type CompanyProfile, getCompanyProfile, saveCompanyProfile } from "./service/company";
export { type PdfOutcome, renderStatementPdf } from "./service/pdf";
export { type CloseBlockers, closeBlocked } from "./close-blockers";
export {
  closePeriod,
  getCloseBlockers,
  PERIOD_CLOSED,
  PERIOD_REOPENED,
  reopenPeriod,
} from "./service/period";
export { createCorrection } from "./service/correct";
export { addManualCharge, removeManualCharge } from "./service/manual";
