import { getStatement, listDocumentEmails } from "@/modules/billing";
import { describeMilestones } from "@/modules/sales";
import { DocumentEmailsCard } from "@/modules/billing/ui/document-emails-card";
import { StatementScreen } from "@/modules/billing/ui/statement-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { EntityHistoryCard } from "../../../_history/entity-history-card";
import { orNotFound } from "../../../register/_lib";
import { billingReader, contractLabels } from "../../_lib";
import {
  addManualChargeAction,
  approveStatementsAction,
  changeLineAmountAction,
  createCorrectionAction,
  discardDraftsAction,
  removeManualChargeAction,
  resetLineAmountAction,
  sendStatementDocumentsAction,
  splitStatementAction,
} from "../../actions";

export const dynamic = "force-dynamic";

/** Billing: one statement of works with its lines and versions (billing.read). */
export default async function StatementPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const actor = await billingReader(locale);
  const statement = await orNotFound(getStatement(getDb(), actor, { statementId: id }));
  const label = (await contractLabels(actor, [statement.contractId]))[statement.contractId];
  const emails = await listDocumentEmails(getDb(), actor, { statementId: id });
  // A milestone statement links back to its sales contract (CRM revision 2 PR E).
  const [milestone] =
    statement.milestoneId && can(actor, "sales.contract.read")
      ? await describeMilestones(getDb(), actor, { ids: [statement.milestoneId] })
      : [];
  return (
    <>
      <StatementScreen
        statement={statement}
        clientName={label?.clientName ?? null}
        clientHref={label ? `/register/clients/${label.clientId}` : null}
        contractHref={label ? `/register/contracts/${statement.contractId}` : null}
        milestone={
          milestone
            ? { label: milestone.label, href: `/sales/contracts/${milestone.contractId}` }
            : null
        }
        approve={
          can(actor, "billing.statement.approve") && can(actor, "billing.statement.generate")
            ? approveStatementsAction
            : undefined
        }
        correct={
          can(actor, "billing.statement.correct") && can(actor, "billing.statement.generate")
            ? createCorrectionAction
            : undefined
        }
        split={
          can(actor, "billing.statement.correct") &&
          can(actor, "billing.statement.approve") &&
          can(actor, "billing.statement.generate")
            ? splitStatementAction
            : undefined
        }
        {...(can(actor, "billing.statement.manual_line") && can(actor, "billing.statement.generate")
          ? {
              addManual: addManualChargeAction,
              removeManual: removeManualChargeAction,
              // Others change amounts on the grid of acts, with approval (ADR-114).
              ...(can(actor, "register.billed.direct")
                ? { changeAmount: changeLineAmountAction, resetAmount: resetLineAmountAction }
                : {}),
            }
          : {})}
        editHref={
          statement.current?.status === "draft" &&
          !milestone &&
          can(actor, "billing.act_edit.write")
            ? `/billing/acts?month=${statement.month}&q=${encodeURIComponent(statement.contractNumber ?? "")}`
            : undefined
        }
        canSetFee={can(actor, "register.fee.write")}
        discard={can(actor, "billing.statement.generate") ? discardDraftsAction : undefined}
      />
      {statement.current?.status === "approved" ? (
        <DocumentEmailsCard
          emails={emails}
          target={{ statementId: id }}
          send={can(actor, "billing.email.send") ? sendStatementDocumentsAction : undefined}
        />
      ) : null}
      <EntityHistoryCard actor={actor} query={{ entityType: "statement", entityId: id }} />
    </>
  );
}
