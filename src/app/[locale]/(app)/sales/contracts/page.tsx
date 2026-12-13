import { listSalesContracts } from "@/modules/sales";
import { ContractsScreen } from "@/modules/sales/ui/contracts-screen";
import { CONTRACT_TABS, type ContractTab } from "@/modules/sales/ui/view";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { contractLabels, contractsReader } from "../_lib";
import { registerContractAction } from "../actions";

export const dynamic = "force-dynamic";

/** Sales contracts by status (sales.contract.read); Legal registers them here. */
export default async function ContractsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { locale } = await params;
  const query = await searchParams;
  const actor = await contractsReader(locale);
  const tab: ContractTab = CONTRACT_TABS.includes(query.tab as ContractTab)
    ? (query.tab as ContractTab)
    : "awaiting_registration";
  const rows = await listSalesContracts(getDb(), actor, { status: tab });
  const labels = await contractLabels(
    actor,
    rows.map((c) => c.clientId),
    rows.flatMap((c) => (c.registerContractId ? [c.registerContractId] : [])),
  );
  const seesSales = can(actor, "sales.read");
  return (
    <ContractsScreen
      tab={tab}
      rows={rows.map((c) => ({
        id: c.id,
        offerNumber: c.offerNumber,
        // The opportunity title often names the client: only for readers of sales.
        title: seesSales ? c.title : c.offerNumber,
        opportunityId: seesSales ? c.opportunityId : null,
        client: labels.clients.get(c.clientId) ?? "—",
        status: c.status as ContractTab,
        totalGrossBani: c.totalGrossBani,
        registerNumber: c.registerContractId
          ? (labels.numbers.get(c.registerContractId) ?? null)
          : null,
        projectId: can(actor, "projects.read") ? c.projectId : null,
        createdAt: c.createdAt.toISOString(),
      }))}
      canRegister={can(actor, "sales.contract.register") && can(actor, "register.contract.write")}
      canSeeProjects={can(actor, "projects.read")}
      register={registerContractAction}
    />
  );
}
