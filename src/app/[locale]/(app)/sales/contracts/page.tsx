import { listMilestones, listSalesContracts, type MilestoneSummary } from "@/modules/sales";
import { ContractsScreen } from "@/modules/sales/ui/contracts-screen";
import { CONTRACT_TABS, type ContractTab } from "@/modules/sales/ui/view";
import { can } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import { getDb } from "@/platform/db";

import { contractLabels, contractSiteOptions, contractsReader } from "../_lib";
import {
  createManualContractAction,
  registerContractAction,
  updateMilestonesAction,
} from "../actions";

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
  // Management changes milestones not yet due or invoiced (M8); the service checks again.
  const canEditMilestones = tab !== "cancelled" && can(actor, "sales.milestone.write");
  const byContract = new Map<string, MilestoneSummary[]>();
  if (canEditMilestones) {
    const all = await listMilestones(getDb(), actor, {
      today: todayInChisinau(new Date()),
      contractIds: rows.slice(0, 500).map((c) => c.id),
    });
    for (const m of all) {
      byContract.set(m.contractId, [...(byContract.get(m.contractId) ?? []), m]);
    }
  }
  const open = (m: MilestoneSummary) => !m.due && m.statementId === null;
  const canCreate = can(actor, "sales.contract.register") && can(actor, "register.contract.write");
  return (
    <ContractsScreen
      tab={tab}
      rows={rows.map((c) => ({
        id: c.id,
        offerNumber: c.offerNumber,
        // The opportunity title often names the client: only for readers of sales.
        // A contract made by hand has its own subject, typed by Legal (ADR-082).
        title: seesSales || c.origin === "manual" ? c.title : (c.offerNumber ?? "—"),
        opportunityId: seesSales ? c.opportunityId : null,
        client: labels.clients.get(c.clientId) ?? "—",
        status: c.status as ContractTab,
        totalGrossBani: c.totalGrossBani,
        registerNumber: c.registerContractId
          ? (labels.numbers.get(c.registerContractId) ?? null)
          : null,
        projectId: can(actor, "projects.read") ? c.projectId : null,
        createdAt: c.createdAt.toISOString(),
        ...(canEditMilestones
          ? {
              editableMilestones: (byContract.get(c.id) ?? []).filter(open).map((m) => ({
                id: m.id,
                version: m.version,
                label: m.label,
                amountBani: m.amountBani,
                dueKind: m.dueKind as "signing" | "stage" | "date",
                dueOn: m.dueOn,
              })),
              fixedMilestonesBani: (byContract.get(c.id) ?? [])
                .filter((m) => !open(m))
                .reduce((sum, m) => sum + m.amountBani, 0n),
            }
          : {}),
      }))}
      canRegister={can(actor, "sales.contract.register") && can(actor, "register.contract.write")}
      canSeeProjects={can(actor, "projects.read")}
      register={registerContractAction}
      updateMilestones={canEditMilestones ? updateMilestonesAction : undefined}
      create={canCreate ? createManualContractAction : undefined}
      sites={canCreate ? await contractSiteOptions(actor) : []}
    />
  );
}
