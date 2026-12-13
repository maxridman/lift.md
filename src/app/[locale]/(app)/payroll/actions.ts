"use server";

import { runAction } from "@/modules/identity";
import {
  addLineSchema,
  addPayrollLine,
  approvePayroll,
  archiveEmployee,
  createEmployee,
  createEmployeeSchema,
  creditIdSchema,
  creditInstallation,
  creditSchema,
  employeeIdSchema,
  generatePayroll,
  markPayrollPaid,
  monthRefSchema,
  monthStepSchema,
  removeCredit,
  reopenPayroll,
  reopenSchema,
  setBaseSalary,
  setBaseSalarySchema,
  setBonusRate,
  setBonusRateSchema,
  updateEmployee,
  updateEmployeeSchema,
  voidLineSchema,
  voidPayrollLine,
} from "@/modules/payroll";
import { getDb } from "@/platform/db";

/*
 * Payroll server actions (M8 phase 7, ADR-061). The services authorize
 * (payroll.read, payroll.write, payroll.approve; suggestions also need
 * projects.read) and audit; the screens only hide what the actor lacks.
 */
const PAYROLL = { revalidate: ["/[locale]/payroll"] } as const;

export async function createEmployeeAction(raw: unknown) {
  return runAction(
    raw,
    createEmployeeSchema,
    (ctx, i, tx) => createEmployee(tx ?? getDb(), ctx, i),
    { ...PAYROLL, name: "payroll.createEmployee", idempotency: { scope: "payroll.employee" } },
  );
}

export async function updateEmployeeAction(raw: unknown) {
  return runAction(raw, updateEmployeeSchema, (ctx, i) => updateEmployee(getDb(), ctx, i), {
    ...PAYROLL,
    name: "payroll.updateEmployee",
  });
}

export async function archiveEmployeeAction(raw: unknown) {
  return runAction(raw, employeeIdSchema, (ctx, i) => archiveEmployee(getDb(), ctx, i), {
    ...PAYROLL,
    name: "payroll.archiveEmployee",
  });
}

export async function setBaseSalaryAction(raw: unknown) {
  return runAction(raw, setBaseSalarySchema, (ctx, i) => setBaseSalary(getDb(), ctx, i), {
    ...PAYROLL,
    name: "payroll.setBaseSalary",
  });
}

export async function setBonusRateAction(raw: unknown) {
  return runAction(raw, setBonusRateSchema, (ctx, i) => setBonusRate(getDb(), ctx, i), {
    ...PAYROLL,
    name: "payroll.setBonusRate",
  });
}

export async function generatePayrollAction(raw: unknown) {
  return runAction(raw, monthRefSchema, (ctx, i) => generatePayroll(getDb(), ctx, i), {
    ...PAYROLL,
    name: "payroll.generate",
  });
}

export async function addPayrollLineAction(raw: unknown) {
  return runAction(raw, addLineSchema, (ctx, i, tx) => addPayrollLine(tx ?? getDb(), ctx, i), {
    ...PAYROLL,
    name: "payroll.addLine",
    idempotency: { scope: "payroll.line" },
  });
}

export async function voidPayrollLineAction(raw: unknown) {
  return runAction(raw, voidLineSchema, (ctx, i) => voidPayrollLine(getDb(), ctx, i), {
    ...PAYROLL,
    name: "payroll.voidLine",
  });
}

export async function creditInstallationAction(raw: unknown) {
  return runAction(raw, creditSchema, (ctx, i) => creditInstallation(getDb(), ctx, i), {
    ...PAYROLL,
    name: "payroll.credit",
  });
}

export async function removeCreditAction(raw: unknown) {
  return runAction(raw, creditIdSchema, (ctx, i) => removeCredit(getDb(), ctx, i), {
    ...PAYROLL,
    name: "payroll.removeCredit",
  });
}

export async function approvePayrollAction(raw: unknown) {
  return runAction(raw, monthStepSchema, (ctx, i) => approvePayroll(getDb(), ctx, i), {
    ...PAYROLL,
    name: "payroll.approve",
  });
}

export async function reopenPayrollAction(raw: unknown) {
  return runAction(raw, reopenSchema, (ctx, i) => reopenPayroll(getDb(), ctx, i), {
    ...PAYROLL,
    name: "payroll.reopen",
  });
}

export async function markPayrollPaidAction(raw: unknown) {
  return runAction(raw, monthStepSchema, (ctx, i) => markPayrollPaid(getDb(), ctx, i), {
    ...PAYROLL,
    name: "payroll.markPaid",
  });
}
