import { getCompanyProfile } from "@/modules/billing";
import { CompanyScreen } from "@/modules/billing/ui/company-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { billingReader } from "../../_lib";
import { saveCompanyProfileAction } from "../../actions";

export const dynamic = "force-dynamic";

/** Billing settings: the company details printed on documents (billing.read). */
export default async function CompanyPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await billingReader(locale);
  const profile = await getCompanyProfile(getDb(), actor);
  return (
    <CompanyScreen
      profile={profile}
      canWrite={can(actor, "billing.vat_rule.write")}
      save={saveCompanyProfileAction}
    />
  );
}
