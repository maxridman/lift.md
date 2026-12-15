import { describeStatements } from "@/modules/billing";
import { getSalesContract } from "@/modules/sales";
import { type ContractMilestoneView, ContractScreen } from "@/modules/sales/ui/contract-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { orNotFound } from "../../../register/_lib";
import { contractLabels, contractsReader } from "../../_lib";
import { updateMilestonesAction } from "../../actions";

export const dynamic = "force-dynamic";

/**
 * One sales contract and its payment milestones (sales.contract.read; CRM
 * revision 2 PR E, ADR-082): each billed milestone links to its statement.
 */
export default async function SalesContractPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const actor = await contractsReader(locale);
  const db = getDb();
  const { contract: c, milestones } = await orNotFound(getSalesContract(db, actor, { id }));
  const labels = await contractLabels(
    actor,
    [c.clientId],
    c.registerContractId ? [c.registerContractId] : [],
  );
  const statementIds = milestones.flatMap((m) => (m.statementId ? [m.statementId] : []));
  const statements = new Map(
    (can(actor, "billing.read") && statementIds.length
      ? await describeStatements(db, actor, { ids: statementIds })
      : []
    ).map((s) => [s.id, s] as const),
  );
  const seesRegister = can(actor, "register.read");
  const canEdit = c.status !== "cancelled" && can(actor, "sales.milestone.write");
  const open = (m: (typeof milestones)[number]) => !m.due && m.statementId === null;
  const rows = milestones.map((m): ContractMilestoneView => {
    const st = m.statementId ? statements.get(m.statementId) : undefined;
    return {
      id: m.id,
      version: m.version,
      label: m.label,
      amountBani: m.amountBani,
      dueKind: m.dueKind as ContractMilestoneView["dueKind"],
      dueStage: m.dueStage,
      dueOn: m.dueOn,
      due: m.due,
      statement: st
        ? {
            id: st.id,
            number: st.number,
            paymentStatus: st.paymentStatus as "unpaid" | "partial" | "paid",
          }
        : null,
      billed: m.statementId !== null,
    };
  });
  return (
    <ContractScreen
      contract={{
        id: c.id,
        offerNumber: c.offerNumber,
        title: c.title,
        opportunityId: can(actor, "sales.read") ? c.opportunityId : null,
        client: labels.clients.get(c.clientId) ?? "—",
        status: c.status as "awaiting_registration" | "registered" | "cancelled",
        totalGrossBani: c.totalGrossBani,
        registerNumber: c.registerContractId
          ? (labels.numbers.get(c.registerContractId) ?? null)
          : null,
        projectId: can(actor, "projects.read") ? c.projectId : null,
        createdAt: c.createdAt.toISOString(),
        ...(canEdit
          ? {
              editableMilestones: milestones.filter(open).map((m) => ({
                id: m.id,
                version: m.version,
                label: m.label,
                amountBani: m.amountBani,
                dueKind: m.dueKind as "signing" | "stage" | "date",
                dueOn: m.dueOn,
              })),
              fixedMilestonesBani: milestones
                .filter((m) => !open(m))
                .reduce((sum, m) => sum + m.amountBani, 0n),
            }
          : {}),
      }}
      origin={c.origin === "manual" ? "manual" : "offer"}
      clientHref={seesRegister ? `/register/clients/${c.clientId}` : null}
      registerHref={
        seesRegister && c.registerContractId ? `/register/contracts/${c.registerContractId}` : null
      }
      milestones={rows}
      updateMilestones={canEdit ? updateMilestonesAction : undefined}
    />
  );
}
