import { getTranslations } from "next-intl/server";

import { describeStatements } from "@/modules/billing";
import { NoticePrompt } from "@/modules/notifications/ui/client-message-parts";
import { getSalesContract, listPaymentNotices } from "@/modules/sales";
import { type ContractMilestoneView, ContractScreen } from "@/modules/sales/ui/contract-screen";
import { type ActorContext, can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { orNotFound } from "../../../register/_lib";
import { sendTemplates } from "../../../_lib/client-messages";
import { contractLabels, contractsReader } from "../../_lib";
import {
  postponePaymentNoticeAction,
  sendPaymentNoticeAction,
  updateMilestonesAction,
} from "../../actions";

export const dynamic = "force-dynamic";

/**
 * One sales contract and its payment milestones (sales.contract.read; CRM
 * revision 2 PR E, ADR-082): each billed milestone links to its statement.
 * A due milestone asks whoever may message clients whether to send the
 * client a payment notice now (CRM revision 2 PR H2, ADR-086).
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
  const notices = await paymentNotices(actor, c.id, c.status === "cancelled");
  return (
    <ContractScreen
      notices={notices}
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

async function paymentNotices(actor: ActorContext, contractId: string, cancelled: boolean) {
  if (cancelled) return null;
  const [notices, templates, t] = await Promise.all([
    listPaymentNotices(getDb(), actor, { contractId }),
    sendTemplates(actor, "payment_notice"),
    getTranslations("notifications.clientSend"),
  ]);
  if (notices.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      {notices.map((n) => (
        <NoticePrompt
          key={n.milestoneId}
          title={t("paymentNoticeTitle", { label: n.label })}
          description={t("paymentNoticeHint")}
          state={n.state}
          at={n.at}
          templates={templates}
          hidden={{ milestoneId: n.milestoneId }}
          send={sendPaymentNoticeAction}
          postpone={postponePaymentNoticeAction}
        />
      ))}
    </div>
  );
}
