/**
 * The pure billing engine (docs/ARCHITECTURE.md section 5): no I/O, no
 * database, no clock. Lint enforces it (eslint.config.mjs, billing engine).
 */
export { roundDiv } from "./arith";
export {
  buildInvoice,
  type InvoiceDraft,
  type InvoiceLineDraft,
  type InvoiceStatement,
} from "./build-invoice";
export { computeStatement, inputsHash } from "./compute-statement";
export {
  computeMilestoneStatement,
  MILESTONE_ENGINE_VERSION,
  type MilestoneLine,
  type MilestoneStatementInput,
  type MilestoneStatementResult,
  splitGross,
} from "./milestone";
export { reviveStatementInput } from "./reproduce";
export * from "./types";
