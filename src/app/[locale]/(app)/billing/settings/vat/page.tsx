import { listVatRules } from "@/modules/billing";
import { VatRulesScreen } from "@/modules/billing/ui/vat-rules-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { todayInChisinau } from "@/platform/dates";

import { billingReader } from "../../_lib";
import { createVatRuleAction } from "../../actions";

export const dynamic = "force-dynamic";

/** Billing settings: VAT rules by building type and line kind (billing.read). */
export default async function VatRulesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await billingReader(locale);
  const rules = await listVatRules(getDb(), actor);
  return (
    <VatRulesScreen
      rules={rules}
      canWrite={can(actor, "billing.vat_rule.write")}
      today={todayInChisinau(new Date())}
      create={createVatRuleAction}
    />
  );
}
