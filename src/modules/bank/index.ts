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
export { archiveBankAccountSchema, createBankAccountSchema } from "./schemas";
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
