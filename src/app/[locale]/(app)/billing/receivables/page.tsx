import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { listReceivables } from "@/modules/billing";
import { ReceivablesScreen } from "@/modules/billing/ui/payments-screens";
import { currentActor } from "@/modules/identity";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

export const dynamic = "force-dynamic";

/**
 * Billing: who owes what, per client (billing.read, or for servicing
 * billing.receivables.read: totals only, no statement pages).
 */
export default async function ReceivablesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !(can(actor, "billing.read") || can(actor, "billing.receivables.read"))) {
    notFound();
  }
  const { today, rows } = await listReceivables(getDb(), actor);
  return (
    <ReceivablesScreen
      rows={rows}
      today={today}
      canOpenAccounts={can(actor, "billing.read")}
      exportHref={
        can(actor, "billing.export") ? `/api/v1/billing/receivables.xlsx?locale=${locale}` : null
      }
    />
  );
}
