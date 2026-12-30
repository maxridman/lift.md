/**
 * Public interface of the bank module (docs/ARCHITECTURE.md section 4.2,
 * ADR-057): own accounts, statement imports, bank lines and their matching
 * to client payments or expense categories.
 */
export {
  archiveBankAccount,
  type BankAccount,
  createBankAccount,
  type ExpenseCategory,
  listBankAccounts,
  listExpenseCategories,
} from "./service/accounts";
export {
  BANK_IMPORT_COMMIT_REQUESTED,
  BANK_IMPORT_MAX_BYTES,
  BANK_IMPORT_REQUESTED,
  BANK_TRANSACTIONS_INGESTED,
  type BankImportDeps,
  type BankImportView,
  COMMIT_IMPORT_SUBSCRIBER,
  commitBankImport,
  failBankImport,
  failStaleBankImports,
  getBankImport,
  type ImportFailureCode,
  type ImportPreview,
  ingestBankImport,
  INGEST_SUBSCRIBER,
  listBankImports,
  requestBankImportCommit,
  startBankImport,
} from "./service/imports";
export {
  archiveBankAccountSchema,
  archiveExpenseRuleSchema,
  assignCategorySchema,
  createBankAccountSchema,
  listTransactionsSchema,
  matchManuallySchema,
  reverseMatchSchema,
  runMatchingSchema,
  suggestionDecisionSchema,
} from "./schemas";
export {
  archiveExpenseRule,
  assignCategory,
  BANK_TRANSACTION_MATCHED,
  confirmSuggestion,
  getBankTransaction,
  listBankTransactions,
  listExpenseRules,
  listIncomingLines,
  matchManually,
  type SuggestionView,
  MATCH_SUBSCRIBER,
  type MatchOutcome,
  rejectSuggestion,
  reverseMatch,
  runMatching,
} from "./service/matching";
export { dedupHash, type StatementSummary, summarizeStatement } from "./engine/dedup";
export { type ExpenseRuleInput, suggestCategory } from "./engine/expense-rules";
export {
  ENGINE_VERSION,
  matchCredit,
  type MatchInput,
  type MatchResult,
  type OpenStatement,
  type PlannedAllocation,
  type Suggestion,
} from "./engine/match";
export { efacturaKey, extractReferences, type References, statementKey } from "./engine/references";
export type {
  BankFeed,
  NormalizedBankTransaction,
  ParsedStatement,
  StatementFileError,
  StatementFileParser,
  StatementFormat,
  StatementParseResult,
} from "./ports";
export {
  type IncomingLine,
  TRANSACTION_TABS,
  type TransactionListRow,
  type TransactionTab,
} from "./db/matching";
