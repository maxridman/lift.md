import { listPeriods } from "@/modules/billing";
import { PeriodsScreen } from "@/modules/billing/ui/periods-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { billingReader } from "../_lib";

export const dynamic = "force-dynamic";

/** Billing: the months, newest first (billing.read). */
export default async function PeriodsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await billingReader(locale);
  const periods = await listPeriods(getDb(), actor);
  return <PeriodsScreen periods={periods} canGenerate={can(actor, "billing.statement.generate")} />;
}
