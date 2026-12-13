import { listBonusRates } from "@/modules/payroll";
import { PayrollSettingsScreen } from "@/modules/payroll/ui/settings-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { todayInChisinau } from "@/platform/dates";

import { payrollReader } from "../_lib";
import { setBonusRateAction } from "../actions";

export const dynamic = "force-dynamic";

/** Payroll settings: the bonus rate history (payroll.read; "Set Bonus Rate" needs payroll.write). */
export default async function PayrollSettingsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const actor = await payrollReader(locale);
  const rates = await listBonusRates(getDb(), actor);
  return (
    <PayrollSettingsScreen
      rates={rates.map((r) => ({ id: r.id, amountBani: r.amountBani, from: r.from, to: r.to }))}
      today={todayInChisinau(new Date())}
      canWrite={can(actor, "payroll.write")}
      setRate={setBonusRateAction}
    />
  );
}
