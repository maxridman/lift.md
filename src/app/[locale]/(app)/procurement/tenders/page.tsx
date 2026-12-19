import {
  type DeclineReason,
  listTenders,
  type ParticipationStatus,
  TENDER_TABS,
  type TenderDecision,
  type TenderTab,
} from "@/modules/tenders";
import { TendersScreen } from "@/modules/tenders/ui/tenders-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { baniText, iso, tenderStaffNames, tendersActor } from "./_lib";

export const dynamic = "force-dynamic";

const LIMIT = 200;

/** Projects > Procurement > Tenders (tenders.read, ADR-095). */
export default async function TendersPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { locale } = await params;
  const { tab: rawTab } = await searchParams;
  const actor = await tendersActor(locale);
  const tab: TenderTab = TENDER_TABS.includes(rawTab as TenderTab)
    ? (rawTab as TenderTab)
    : "suggestions";
  const now = new Date();
  const [list, names] = await Promise.all([
    listTenders(getDb(), actor, { tab, limit: LIMIT }, { now: () => now }),
    tenderStaffNames(actor),
  ]);
  return (
    <TendersScreen
      tab={tab}
      now={now.toISOString()}
      limit={LIMIT}
      counts={list.counts}
      canSettings={can(actor, "tenders.settings")}
      rows={list.rows.map((r) => ({
        id: r.id,
        ocid: r.ocid,
        title: r.title,
        buyer: r.buyerName,
        region: r.region,
        valueBani: baniText(r.valueBani),
        currency: r.currency,
        cpv: r.mainCpv,
        bidDeadline: iso(r.bidDeadline),
        decision: r.decision as TenderDecision,
        declineReason: r.declineReason as DeclineReason | null,
        bidStatus: r.participationStatus as ParticipationStatus | null,
        lead: r.leadUserId ? (names.get(r.leadUserId) ?? null) : null,
      }))}
    />
  );
}
