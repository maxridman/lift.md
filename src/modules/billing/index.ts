/** The billing module's public API (docs/ARCHITECTURE.md section 4.2). */
export {
  createVatRule,
  isLockedFrom,
  listVatRules,
  projectWorkVatRule,
  type VatRule,
  vatRuleBasis,
} from "./service/vat-rules";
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
  describeStatements,
  statementPaidAmounts,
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
export * from "./act-edits";
export {
  type ApprovalResult,
  approveStatements,
  type DocumentSnapshot,
  RENDER_PDF_SUBSCRIBER,
  STATEMENT_APPROVED,
} from "./service/approve";
export {
  type CompanyProfile,
  documentSupplier,
  type DocumentSupplier,
  getCompanyProfile,
  saveCompanyProfile,
} from "./service/company";
export { monthStatementPdfs, type PdfOutcome, renderStatementPdf } from "./service/pdf";
export { issueMilestoneStatement, type MilestoneIssueResult } from "./service/milestones";
export { type CloseBlockers, closeBlocked } from "./close-blockers";
export {
  closePeriod,
  contractActsFrom,
  getCloseBlockers,
  lateBillingMonth,
  PERIOD_CLOSED,
  PERIOD_REOPENED,
  reopenPeriod,
} from "./service/period";
export { createCorrection } from "./service/correct";
export { splitStatement, type SplitResult } from "./service/split";
export { addManualCharge, removeManualCharge } from "./service/manual";
export { changeLineAmount, resetLineAmount } from "./service/line-amount";
export {
  type ActEditSetView,
  type ActView,
  assertDirectEdit,
  checkActs,
  listActs,
  needsActEdit,
  recallActEdits,
  saveActEdits,
  saveManyActEdits,
  sendActEdits,
} from "./service/act-edits";
export {
  approveActEdits,
  type ApproveActEditsResult,
  countActEdits,
  listSentActEdits,
  previewSentActEdits,
  returnActEdits,
  type SentActEdits,
} from "./service/act-edits-decide";
export type { ActState, ActStop, ActUnit, StoredEdit } from "./act-view";
export { discardDrafts, type DiscardResult } from "./service/discard";
export {
  BILLING_FILES,
  type Deferral,
  decideDeferral,
  listDeferrals,
  requestDeferral,
} from "./service/deferrals";
export { type ReminderOutcome, sendDebtorReminders } from "./service/reminders";
export {
  EFACTURA_POST_SUBSCRIBER,
  EFACTURA_PROVIDER,
  EFACTURA_UPLOAD_REQUESTED,
  exportInvoicesXml,
  type InvoiceView,
  type IssueResult,
  issueInvoices,
  listMonthInvoices,
  markInvoicesExported,
  type MonthInvoices,
  requestEFacturaUpload,
  type SendResult,
} from "./service/invoices";
export {
  type EFacturaSettings,
  getEFacturaSettings,
  MAX_ATTEMPTS as EFACTURA_MAX_ATTEMPTS,
  processEFacturaUploads,
  saveEFacturaSettings,
  syncEFacturaStatuses,
  type SyncRun,
  type UploadRun,
} from "./service/efactura";
export {
  EFACTURA_STATUS,
  type EFacturaCredentials,
  type EFacturaGateway,
  type EFacturaGatewayFactory,
  type EFacturaRef,
  type FoundInvoice,
  type PostResult,
} from "./efactura/gateway";
export {
  EFACTURA_HOSTS_HINT,
  EFACTURA_TEST_ENDPOINT,
  isEFacturaEndpoint,
} from "./efactura/endpoint";
export {
  allocatePayment,
  type AllocationPlan,
  checkPaidTotals,
  exportReceivablesXlsx,
  findStatementsForMatching,
  getClientAccount,
  getPayment,
  listBilledClientIds,
  mergeOpenItems,
  listPayments,
  listReceivables,
  type PaymentView,
  planOldestFirst,
  type ReceivableView,
  recordBankPayment,
  recordPayment,
  reverseAllocation,
  voidBankPayment,
  voidPayment,
} from "./service/payments";
export type { MatchableStatement } from "./db/payments";
export {
  addReceivable,
  createReceivableType,
  listOpenItems,
  listReceivableTypes,
  type OpenItem,
  type ReceivableType,
  updateReceivableType,
  voidReceivable,
} from "./service/receivables";
export {
  exportPeriodComparisonXlsx,
  type ReproduceMismatch,
  reproduceStatements,
} from "./service/reproduce";
export { PAYMENT_METHODS, type PaymentMethod } from "./db/schema";
export {
  type DocumentEmail,
  type DocumentSendRow,
  listDocumentEmails,
  previewDocumentSend,
  sendDocuments,
  sendStatementDocuments,
  type SkipReason,
} from "./service/send";
