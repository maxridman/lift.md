import { getTranslations } from "next-intl/server";

import { getPayment, listReceivableTypes } from "@/modules/billing";
import { typeLabel } from "@/modules/billing/ui/receivable-type-label";
import { PaymentScreen } from "@/modules/billing/ui/payments-screens";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { orNotFound } from "../../../register/_lib";
import { billingReader, clientNames, idParam } from "../../_lib";
import { allocatePaymentAction, reverseAllocationAction, voidPaymentAction } from "../../actions";

export const dynamic = "force-dynamic";

/** Billing: one payment with its allocations (billing.read; changes need billing.payment.write). */
export default async function PaymentPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const actor = await billingReader(locale);
  const view = await orNotFound(getPayment(getDb(), actor, { paymentId: idParam(id) }));
  const [client] = await clientNames(actor, [view.payment.clientId]);
  const against = view.payment.receivableTypeId
    ? (await listReceivableTypes(getDb(), actor)).find(
        (x) => x.id === view.payment.receivableTypeId,
      )
    : undefined;
  const tt = await getTranslations("billing.receivableTypes");
  const againstLabel = against ? typeLabel((k) => tt(k as never), against) : null;
  return (
    <PaymentScreen
      view={view}
      againstLabel={againstLabel}
      clientName={client?.name ?? null}
      canWrite={can(actor, "billing.payment.write")}
      allocate={allocatePaymentAction}
      reverse={reverseAllocationAction}
      voidIt={voidPaymentAction}
    />
  );
}
