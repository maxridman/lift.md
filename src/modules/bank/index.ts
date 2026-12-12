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
export type {
  BankFeed,
  NormalizedBankTransaction,
  ParsedStatement,
  StatementFileError,
  StatementFileParser,
  StatementFormat,
  StatementParseResult,
} from "./ports";
