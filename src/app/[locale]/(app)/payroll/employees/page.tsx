import { listStaff } from "@/modules/identity";
import { listEmployees } from "@/modules/payroll";
import { PayrollEmployeesScreen } from "@/modules/payroll/ui/employees-screen";
import { currentSalary } from "@/modules/payroll/ui/view";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { todayInChisinau } from "@/platform/dates";

import { payrollReader } from "../_lib";
import {
  archiveEmployeeAction,
  createEmployeeAction,
  setBaseSalaryAction,
  updateEmployeeAction,
} from "../actions";

export const dynamic = "force-dynamic";

/**
 * Payroll: employees (payroll.read; changes need payroll.write). `?archived=1`
 * includes archived ones. A login can be linked only by someone who sees the
 * installation task workers (projects.task.work), the people suggestions use.
 */
export default async function PayrollEmployeesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ archived?: string }>;
}) {
  const { locale } = await params;
  const actor = await payrollReader(locale);
  const includeArchived = (await searchParams).archived === "1";
  const db = getDb();
  const canWrite = can(actor, "payroll.write");
  const [employees, staff] = await Promise.all([
    listEmployees(db, actor, { includeArchived }),
    canWrite && can(actor, "projects.task.work")
      ? listStaff(db, actor, { permission: "projects.task.work" })
      : Promise.resolve([]),
  ]);
  const today = todayInChisinau(new Date());
  return (
    <PayrollEmployeesScreen
      employees={employees.map((e) => ({
        id: e.id,
        version: e.version,
        name: e.name,
        position: e.position,
        iban: e.iban,
        userId: e.userId,
        employedFrom: e.employedFrom,
        employedTo: e.employedTo,
        archived: e.archivedAt !== null,
        salary: currentSalary(e.salaries, today),
      }))}
      includeArchived={includeArchived}
      users={staff.map((s) => ({ id: s.id, name: s.name }))}
      today={today}
      canWrite={canWrite}
      create={createEmployeeAction}
      update={updateEmployeeAction}
      archive={archiveEmployeeAction}
      setSalary={setBaseSalaryAction}
    />
  );
}
