import { getClient, listElevators } from "@/modules/register";
import { ClientDetailScreen } from "@/modules/register/ui/client-detail-screen";
import { getDb } from "@/platform/db";

import { EntityHistoryCard } from "../../../_history/entity-history-card";
import { orNotFound, registerReader } from "../../_lib";

export const dynamic = "force-dynamic";

/** Register: one client with its buildings, elevators, contracts, bank accounts and contacts. */
export default async function ClientPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const actor = await registerReader(locale);
  const client = await orNotFound(getClient(getDb(), actor, id));
  const elevators = await listElevators(getDb(), actor, { clientId: client.id, limit: 200 });
  return (
    <>
      <ClientDetailScreen
        client={client}
        elevators={elevators.items.map((e) => ({
          ...e,
          status: e.status as "active" | "decommissioned",
        }))}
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
