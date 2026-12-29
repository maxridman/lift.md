import { companyLookup } from "@/composition";
import { needsActEdit } from "@/modules/billing";
import { listClientThreads } from "@/modules/mail";
import { ClientEmailCard } from "@/modules/mail/ui/client-email-card";
import {
  getClient,
  getClientRegisterInfo,
  listClientContractFiles,
  listElevators,
} from "@/modules/register";
import { ClientContractFilesCard } from "@/modules/register/ui/client-contract-files-card";
import { ClientDetailScreen } from "@/modules/register/ui/client-detail-screen";
import { StateRegisterPanel } from "@/modules/register/ui/state-register-panel";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { EntityHistoryCard } from "../../../_history/entity-history-card";
import { threadItem } from "../../../mail/_lib";
import { orNotFound, registerReader } from "../../_lib";
import { updateClientFromRegisterAction } from "../actions";
import { setBuildingTypeAction } from "./actions";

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
  // Only threads from mailboxes the viewer already reads (their own, their shared inboxes).
  const mailThreads = can(actor, "mail.client.read")
    ? await listClientThreads(getDb(), actor, { clientId: client.id, limit: 10 })
    : null;
  // Contract files (ADR-101): office roles read them; field roles see none.
  const contractFiles = can(actor, "register.contract.files.read")
    ? await listClientContractFiles(getDb(), actor, client.id)
    : null;
  const typeOnActs = can(actor, "register.building.set_type")
    ? (
        await Promise.all(
          client.buildings.map(async ({ id: buildingId }) =>
            (await needsActEdit(getDb(), actor, { buildingId })) ? [buildingId] : [],
          ),
        )
      ).flat()
    : [];
  return (
    <>
      <ClientDetailScreen
        client={client}
        setBuildingType={setBuildingTypeAction}
        typeOnActs={typeOnActs}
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
      {contractFiles ? (
        <ClientContractFilesCard contracts={client.contracts} files={contractFiles} />
      ) : null}
      {mailThreads ? (
        <ClientEmailCard
          threads={mailThreads.map((t) => threadItem(t, new Map([[client.id, client.legalName]])))}
        />
      ) : null}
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
