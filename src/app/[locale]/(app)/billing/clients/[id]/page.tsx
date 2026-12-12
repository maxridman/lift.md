import { notFound } from "next/navigation";

import { getClientAccount } from "@/modules/billing";
import { ClientAccountScreen } from "@/modules/billing/ui/payments-screens";
import { getDb } from "@/platform/db";

import { billingReader, clientNames, idParam } from "../../_lib";

export const dynamic = "force-dynamic";

/** Billing: one client's approved statements and payments (billing.read). */
export default async function ClientAccountPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const actor = await billingReader(locale);
  const clientId = idParam(id);
  const [client] = await clientNames(actor, [clientId]);
  if (!client) notFound();
  const account = await getClientAccount(getDb(), actor, { clientId });
  return <ClientAccountScreen clientName={client.name} account={account} />;
}
