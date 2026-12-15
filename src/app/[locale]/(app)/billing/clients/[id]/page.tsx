import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { getClientAccount } from "@/modules/billing";
import { ClientAccountScreen } from "@/modules/billing/ui/payments-screens";
import { listClientMessages } from "@/modules/notifications";
import {
  ClientMessagesCard,
  ClientSendButton,
} from "@/modules/notifications/ui/client-message-parts";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { sendTemplates } from "../../../_lib/client-messages";
import { billingReader, clientNames, idParam } from "../../_lib";
import { sendDebtorRemindersAction } from "../../actions";

export const dynamic = "force-dynamic";

/**
 * Billing: one client's approved statements and payments (billing.read),
 * the messages sent to the client, and "Send reminder" with
 * notifications.client.send (CRM revision 2 PR H2, ADR-086).
 */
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
  const db = getDb();
  const [account, messages, templates, t] = await Promise.all([
    getClientAccount(db, actor, { clientId }),
    listClientMessages(db, actor, { clientId }),
    sendTemplates(actor, "debtor_reminder"),
    getTranslations("notifications.clientSend"),
  ]);
  return (
    <ClientAccountScreen
      clientName={client.name}
      account={account}
      actions={
        can(actor, "notifications.client.send") ? (
          <ClientSendButton
            label={t("remind")}
            title={t("remindTitle", { client: client.name })}
            templates={templates}
            hidden={{ clientIds: [clientId] }}
            action={sendDebtorRemindersAction}
            success={t("remindersQueued")}
          />
        ) : null
      }
    >
      <ClientMessagesCard messages={messages} />
    </ClientAccountScreen>
  );
}
