import { listBilledClientIds, listPayments, listReceivableTypes } from "@/modules/billing";
import { PaymentsScreen } from "@/modules/billing/ui/payments-screens";
import { can } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import { getDb } from "@/platform/db";

import { billingReader, clientNames } from "../_lib";
import { recordPaymentAction } from "../actions";

export const dynamic = "force-dynamic";

/** Billing: payments received, newest first (billing.read; recording needs billing.payment.write). */
export default async function PaymentsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await billingReader(locale);
  const db = getDb();
  const canWrite = can(actor, "billing.payment.write");
  const [payments, types] = await Promise.all([
    listPayments(db, actor, {}),
    listReceivableTypes(db, actor),
  ]);
  const billed = canWrite ? await listBilledClientIds(db, actor) : [];
  const clients = await clientNames(actor, [...billed, ...payments.map((p) => p.clientId)]);
  const sorted = clients.toSorted((a, b) => a.name.localeCompare(b.name, locale));
  const billedSet = new Set(billed);
  return (
    <PaymentsScreen
      payments={payments}
      clients={sorted}
      pickable={sorted.filter((c) => billedSet.has(c.id))}
      canWrite={canWrite}
      record={recordPaymentAction}
      types={types}
      today={todayInChisinau(new Date())}
    />
  );
}
