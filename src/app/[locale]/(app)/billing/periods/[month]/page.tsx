import {
  getCloseBlockers,
  getCompanyProfile,
  getPeriodChecklist,
  listDocumentEmails,
  listMonthInvoices,
  listMonthStatements,
  previewDocumentSend,
} from "@/modules/billing";
import { DocumentEmailsCard } from "@/modules/billing/ui/document-emails-card";
import { InvoicesCard } from "@/modules/billing/ui/invoices-card";
import { MonthScreen } from "@/modules/billing/ui/month-screen";
import { efacturaMode } from "@/composition";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { billingReader, contractLabels, monthParam } from "../../_lib";
import {
  approveStatementsAction,
  closePeriodAction,
  discardDraftsAction,
  generatePeriodAction,
  issueInvoicesAction,
  markInvoicesExportedAction,
  reopenPeriodAction,
  sendDocumentsAction,
  sendToEFacturaAction,
} from "../../actions";

export const dynamic = "force-dynamic";

/** Billing: one month's checklist and statements for review (billing.read). */
export default async function MonthPage({
  params,
}: {
  params: Promise<{ locale: string; month: string }>;
}) {
  const { locale, month: raw } = await params;
  const actor = await billingReader(locale);
  const month = monthParam(raw);
  const db = getDb();
  const canClose = can(actor, "billing.period.close");
  const [checklist, rows, profile, invoices] = await Promise.all([
    getPeriodChecklist(db, actor, { month }),
    listMonthStatements(db, actor, { month }),
    getCompanyProfile(db, actor),
    listMonthInvoices(db, actor, { month }, { mode: efacturaMode() }),
  ]);
  const canExport = can(actor, "billing.export");
  const canEmail = can(actor, "billing.email.send");
  const [emails, preview] = await Promise.all([
    listDocumentEmails(db, actor, { month }),
    canEmail ? previewDocumentSend(db, actor, { month }) : Promise.resolve(undefined),
  ]);
  const blockers = canClose ? await getCloseBlockers(db, actor, { month }) : undefined;
  const contracts = await contractLabels(
    actor,
    rows.map((r) => r.contractId),
  );
  return (
    <MonthScreen
      checklist={checklist}
      rows={rows}
      contracts={contracts}
      canGenerate={can(actor, "billing.statement.generate")}
      canSeeServicing={can(actor, "servicing.read")}
      generate={generatePeriodAction}
      discard={can(actor, "billing.statement.generate") ? discardDraftsAction : undefined}
      canApprove={
        can(actor, "billing.statement.approve") && can(actor, "billing.statement.generate")
      }
      approve={approveStatementsAction}
      profileMissing={profile === null}
      closeBlockers={blockers}
      close={canClose ? closePeriodAction : undefined}
      reopen={can(actor, "billing.period.reopen") ? reopenPeriodAction : undefined}
      pdfZipHref={`/api/v1/billing/periods/${month}/statements.zip`}
      comparisonHref={
        canExport ? `/api/v1/billing/periods/${month}/statements.xlsx?locale=${locale}` : undefined
      }
      invoices={
        <>
          <InvoicesCard
            month={month}
            data={invoices}
            closed={checklist.status === "closed"}
            issue={can(actor, "billing.statement.approve") ? issueInvoicesAction : undefined}
            send={can(actor, "billing.efactura.upload") ? sendToEFacturaAction : undefined}
            markExported={
              can(actor, "billing.efactura.upload") ? markInvoicesExportedAction : undefined
            }
            exportHref={canExport ? `/api/v1/billing/periods/${month}/efactura.xml` : undefined}
            settingsHref={
              can(actor, "admin.integrations.manage") ? "/billing/settings/efactura" : undefined
            }
          />
          <DocumentEmailsCard
            emails={emails}
            target={{ month }}
            preview={preview}
            send={canEmail ? sendDocumentsAction : undefined}
          />
        </>
      }
    />
  );
}
