import { listPeriods } from "@/modules/billing";
import { PeriodsScreen } from "@/modules/billing/ui/periods-screen";
import { getDb } from "@/platform/db";
import { previousMonth, todayInChisinau } from "@/platform/dates";

import { billingReader } from "../_lib";

export const dynamic = "force-dynamic";

/** Billing: the months, newest first (billing.read). */
export default async function PeriodsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await billingReader(locale);
  const periods = await listPeriods(getDb(), actor);
  // The month just ended is the one to bill.
  const suggested = previousMonth(todayInChisinau(new Date()).slice(0, 7));
  return <PeriodsScreen periods={periods} suggested={suggested} />;
}
