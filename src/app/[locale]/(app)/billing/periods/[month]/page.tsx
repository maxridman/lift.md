import {
  getCloseBlockers,
  getCompanyProfile,
  getPeriodChecklist,
  listMonthStatements,
} from "@/modules/billing";
import { MonthScreen } from "@/modules/billing/ui/month-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { billingReader, contractLabels, monthParam } from "../../_lib";
import {
  approveStatementsAction,
  closePeriodAction,
  generatePeriodAction,
  reopenPeriodAction,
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
  const [checklist, rows, profile] = await Promise.all([
    getPeriodChecklist(db, actor, { month }),
    listMonthStatements(db, actor, { month }),
    getCompanyProfile(db, actor),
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
      canApprove={
        can(actor, "billing.statement.approve") && can(actor, "billing.statement.generate")
      }
      approve={approveStatementsAction}
      profileMissing={profile === null}
      closeBlockers={blockers}
      close={canClose ? closePeriodAction : undefined}
      reopen={can(actor, "billing.period.reopen") ? reopenPeriodAction : undefined}
    />
  );
}
