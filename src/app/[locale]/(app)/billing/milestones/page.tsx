import { describeStatements } from "@/modules/billing";
import { listMilestones } from "@/modules/sales";
import { MilestonesScreen } from "@/modules/sales/ui/milestones-screen";
import { MILESTONE_TABS, type MilestoneTab } from "@/modules/sales/ui/view";
import { can } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import { getDb } from "@/platform/db";

import { contractLabels, contractsReader } from "../../sales/_lib";
import { issueMilestoneAction } from "../actions";

export const dynamic = "force-dynamic";

/** Payment milestones of installation contracts, for accounting (sales.contract.read). */
export default async function MilestonesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { locale } = await params;
  const query = await searchParams;
  const actor = await contractsReader(locale);
  const tab: MilestoneTab = MILESTONE_TABS.includes(query.tab as MilestoneTab)
    ? (query.tab as MilestoneTab)
    : "due";
  const all = await listMilestones(getDb(), actor, { today: todayInChisinau(new Date()) });
  const rows = all.filter((m) =>
    tab === "all"
      ? true
      : tab === "invoiced"
        ? m.statementId !== null
        : tab === "due"
          ? m.due && m.statementId === null
          : !m.due,
  );
  const labels = await contractLabels(
    actor,
    rows.map((m) => m.clientId),
    rows.flatMap((m) => (m.registerContractId ? [m.registerContractId] : [])),
  );
  const seesSales = can(actor, "sales.read");
  const statementIds = rows.flatMap((m) => (m.statementId ? [m.statementId] : []));
  const statements = new Map(
    (can(actor, "billing.read")
      ? await describeStatements(getDb(), actor, { ids: statementIds })
      : []
    ).map((s) => [s.id, s] as const),
  );
  const canIssue =
    can(actor, "billing.statement.approve") && can(actor, "billing.statement.generate");
  return (
    <MilestonesScreen
      tab={tab}
      issue={canIssue ? issueMilestoneAction : undefined}
      rows={rows.map((m) => ({
        id: m.id,
        label: m.label,
        amountBani: m.amountBani,
        dueKind: m.dueKind,
        dueStage: m.dueStage,
        dueOn: m.dueOn,
        dueAt: m.dueAt?.toISOString() ?? null,
        due: m.due,
        client: labels.clients.get(m.clientId) ?? "—",
        contractId: m.contractId,
        offerNumber: m.offerNumber,
        opportunityId: seesSales ? m.opportunityId : null,
        registerNumber: m.registerContractId
          ? (labels.numbers.get(m.registerContractId) ?? null)
          : null,
        statement: (() => {
          const st = m.statementId ? statements.get(m.statementId) : undefined;
          return st
            ? {
                id: st.id,
                number: st.number,
                paymentStatus: st.paymentStatus as "unpaid" | "partial" | "paid",
              }
            : null;
        })(),
      }))}
    />
  );
}
