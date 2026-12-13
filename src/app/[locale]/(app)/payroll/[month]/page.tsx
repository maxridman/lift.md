import {
  getPayrollMonth,
  listEmployees,
  listInstallationSuggestions,
  type LineKind,
  type MonthStatus,
  type WithholdingSubkind,
} from "@/modules/payroll";
import { PayrollMonthScreen } from "@/modules/payroll/ui/month-screen";
import type { InstallationSuggestionRow } from "@/modules/payroll/ui/view";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { monthParam, payrollReader } from "../_lib";
import {
  addPayrollLineAction,
  approvePayrollAction,
  creditInstallationAction,
  generatePayrollAction,
  markPayrollPaidAction,
  removeCreditAction,
  reopenPayrollAction,
  voidPayrollLineAction,
} from "../actions";

export const dynamic = "force-dynamic";

/**
 * Payroll: one month (payroll.read). Changes need payroll.write, the
 * approve, reopen and paid steps payroll.approve; installation suggestions
 * also projects.read.
 */
export default async function PayrollMonthPage({
  params,
}: {
  params: Promise<{ locale: string; month: string }>;
}) {
  const { locale, month: raw } = await params;
  const actor = await payrollReader(locale);
  const month = monthParam(raw);
  const first = `${month}-01`;
  const db = getDb();
  const canWrite = can(actor, "payroll.write");
  const [view, people] = await Promise.all([
    getPayrollMonth(db, actor, { month: first }),
    listEmployees(db, actor, { includeArchived: true }),
  ]);
  const status = (view.record?.status ?? null) as MonthStatus | null;
  const draft = status === null || status === "draft";
  const found =
    canWrite && draft && can(actor, "projects.read")
      ? await listInstallationSuggestions(db, actor, { month: first })
      : undefined;
  // Names as approved for the month's payees, else the current ones.
  const names = new Map(people.map((p) => [p.id, p.name]));
  for (const e of view.employees) names.set(e.employeeId, e.name);
  const name = (id: string) => names.get(id) ?? "—";
  const suggestions: InstallationSuggestionRow[] | undefined = found?.map((s) => ({
    projectId: s.projectId,
    number: s.number,
    title: s.title,
    completedAt: s.completedAt.toISOString(),
    suggested: s.suggestedEmployeeIds.map((id) => ({ id, name: name(id) })),
    creditedIds: s.creditedEmployeeIds,
  }));
  return (
    <PayrollMonthScreen
      view={{
        month,
        status,
        version: view.record?.version ?? null,
        generatedAt: view.record?.generatedAt?.toISOString() ?? null,
        approvedAt: view.record?.approvedAt?.toISOString() ?? null,
        paidAt: view.record?.paidAt?.toISOString() ?? null,
        stale: view.stale,
        blocking: view.blocking,
        totals: view.totals,
        employees: view.employees,
        lines: view.lines.map((l) => ({
          id: l.id,
          employeeId: l.employeeId,
          employeeName: name(l.employeeId),
          kind: l.kind as LineKind,
          subkind: (l.subkind ?? null) as WithholdingSubkind | null,
          amountBani: l.amountBani,
          days: l.days ?? null,
          quantity: l.quantity ?? null,
          note: l.note ?? null,
          computed: l.computed,
          voided: l.voidedAt !== null,
          voidReason: l.voidReason ?? null,
        })),
        credits: view.credits.map((c) => ({
          id: c.id,
          projectId: c.projectId,
          employeeId: c.employeeId,
          employeeName: name(c.employeeId),
        })),
      }}
      employees={people
        .filter((p) => p.archivedAt === null)
        .map((p) => ({ id: p.id, name: p.name }))}
      suggestions={suggestions}
      canWrite={canWrite}
      canApprove={can(actor, "payroll.approve")}
      exportHref={`/api/v1/payroll/${month}/export.xlsx?locale=${locale}`}
      actions={{
        generate: generatePayrollAction,
        addLine: addPayrollLineAction,
        voidLine: voidPayrollLineAction,
        credit: creditInstallationAction,
        removeCredit: removeCreditAction,
        approve: approvePayrollAction,
        reopen: reopenPayrollAction,
        markPaid: markPayrollPaidAction,
      }}
    />
  );
}
