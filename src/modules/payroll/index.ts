/**
 * Public interface of the payroll module (docs/ARCHITECTURE.md section 4.2,
 * ADR-061): employees, dated salaries, the installation bonus, payroll months
 * with their lines, approval and the XLSX export for 1C and the bank. Every
 * function needs an explicit-only payroll.* grant.
 */
export {
  archiveEmployee,
  createEmployee,
  type DatedAmount,
  type Employee,
  listBonusRates,
  listEmployees,
  setBaseSalary,
  setBonusRate,
  updateEmployee,
} from "./service/employees";
export {
  addPayrollLine,
  approvePayroll,
  creditInstallation,
  generatePayroll,
  getPayrollMonth,
  type InstallationCredit,
  type InstallationSuggestion,
  listInstallationSuggestions,
  listPayrollMonths,
  markPayrollPaid,
  type PayrollLine,
  type PayrollMonth,
  type PayrollMonthView,
  removeCredit,
  reopenPayroll,
  voidPayrollLine,
} from "./service/months";
export { exportPayrollXlsx } from "./service/export";
export {
  COMPUTED_KINDS,
  LINE_KINDS,
  type LineKind,
  MONTH_STATUSES,
  type MonthStatus,
  WITHHOLDING_SUBKINDS,
  type WithholdingSubkind,
} from "./engine/model";
export { type PayrollWarning, PAYROLL_ENGINE_VERSION } from "./engine/compute";
export * from "./schemas";
