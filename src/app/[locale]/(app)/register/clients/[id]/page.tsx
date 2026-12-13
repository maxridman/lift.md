import { companyLookup } from "@/composition";
import { getClient, getClientRegisterInfo, listElevators } from "@/modules/register";
import { ClientDetailScreen } from "@/modules/register/ui/client-detail-screen";
import { StateRegisterPanel } from "@/modules/register/ui/state-register-panel";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { EntityHistoryCard } from "../../../_history/entity-history-card";
import { orNotFound, registerReader } from "../../_lib";
import { updateClientFromRegisterAction } from "../actions";

export const dynamic = "force-dynamic";

/**
 * Register: one client with its buildings, elevators, contracts, bank
 * accounts and contacts; with companydir.read, what the state register says
 * about it (ADR-062).
 */
export default async function ClientPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const actor = await registerReader(locale);
  const client = await orNotFound(getClient(getDb(), actor, id));
  const elevators = await listElevators(getDb(), actor, { clientId: client.id, limit: 200 });
  const registerInfo = can(actor, "companydir.read")
    ? await getClientRegisterInfo(getDb(), actor, { clientId: client.id }, { companyLookup })
    : null;
  const canUpdate = can(actor, "register.client.write") && !client.archived;
  return (
    <>
      <ClientDetailScreen
        client={client}
        elevators={elevators.items.map((e) => ({
          ...e,
          status: e.status as "active" | "decommissioned",
        }))}
        registerPanel={
          registerInfo ? (
            <StateRegisterPanel
              client={{ id: client.id, updatedAt: client.updatedAt }}
              info={registerInfo}
              update={canUpdate ? updateClientFromRegisterAction : undefined}
            />
          ) : undefined
        }
      />
      <EntityHistoryCard
        actor={actor}
        query={{
          entityType: "client",
          entityId: client.id,
          also: [
            { entityType: "building", entityIds: client.buildings.map((b) => b.id) },
            { entityType: "contact", entityIds: client.contacts.map((c) => c.id) },
            { entityType: "bank_account", entityIds: client.bankAccounts.map((a) => a.id) },
          ],
        }}
      />
    </>
  );
}
