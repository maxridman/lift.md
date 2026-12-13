import { listPayrollMonths } from "@/modules/payroll";
import { PayrollMonthsScreen } from "@/modules/payroll/ui/months-screen";
import { getDb } from "@/platform/db";
import { todayInChisinau } from "@/platform/dates";

import { payrollReader } from "./_lib";

export const dynamic = "force-dynamic";

/** Payroll: the months, newest first, and "Open Month" (payroll.read). */
export default async function PayrollPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await payrollReader(locale);
  const months = await listPayrollMonths(getDb(), actor);
  return (
    <PayrollMonthsScreen
      months={months.map((m) => ({
        month: m.month.slice(0, 7),
        status: m.status as "draft",
        generatedAt: m.generatedAt?.toISOString() ?? null,
        approvedAt: m.approvedAt?.toISOString() ?? null,
        paidAt: m.paidAt?.toISOString() ?? null,
        reopenCount: m.reopenCount,
      }))}
      suggested={todayInChisinau(new Date()).slice(0, 7)}
    />
  );
}
