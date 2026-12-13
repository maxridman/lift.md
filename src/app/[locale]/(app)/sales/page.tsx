import { getBoard, type OpportunityStage } from "@/modules/sales";
import { SalesScreen } from "@/modules/sales/ui/sales-screen";
import { type SalesView, whoLabel } from "@/modules/sales/ui/view";
import { can } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import { getDb } from "@/platform/db";

import { createLeadAction, markLostAction, moveOpportunityAction } from "./actions";
import { ownerOptions, salesNames, salesReader, siteLabels, siteOptions } from "./_lib";

export const dynamic = "force-dynamic";

/** The sales board, or the same opportunities as a list (sales.read; changes need sales.write). */
export default async function SalesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const { locale } = await params;
  const { view } = await searchParams;
  const actor = await salesReader(locale);
  const canWrite = can(actor, "sales.write");
  const [board, names, owners, sites] = await Promise.all([
    getBoard(getDb(), actor),
    salesNames(actor),
    ownerOptions(actor),
    siteOptions(actor),
  ]);
  const labels = await siteLabels(
    actor,
    board.flatMap((o) => (o.buildingId ? [o.buildingId] : [])),
  );
  return (
    <SalesScreen
      view={(view === "list" ? "list" : "board") satisfies SalesView}
      opportunities={board.map((o) => ({
        id: o.id,
        number: o.number,
        title: o.title,
        stage: o.stage as OpportunityStage,
        who: whoLabel(o.buildingId ? labels.get(o.buildingId)?.clientName : null, o.prospectName),
        owner: names.get(o.ownerId) ?? null,
        estimatedBani: o.estimatedBani,
        source: o.source,
        createdOn: todayInChisinau(o.createdAt),
      }))}
      sites={sites}
      owners={owners}
      canWrite={canWrite}
      actions={{
        createLead: createLeadAction,
        move: moveOpportunityAction,
        markLost: markLostAction,
      }}
    />
  );
}
