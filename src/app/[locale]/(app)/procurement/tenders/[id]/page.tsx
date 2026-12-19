import { notFound } from "next/navigation";

import {
  type DeclineReason,
  getTender,
  listTenderLeads,
  type ParticipationStatus,
  type TenderDecision,
} from "@/modules/tenders";
import { TenderScreen } from "@/modules/tenders/ui/tender-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { orNotFound } from "../../../register/_lib";
import { decideTenderAction, saveParticipationAction } from "../actions";
import { baniText, iso, tenderStaffNames, tendersActor } from "../_lib";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One public tender (tenders.read, ADR-095). */
export default async function TenderPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const actor = await tendersActor(locale);
  if (!UUID.test(id)) notFound();
  const db = getDb();
  const bid = can(actor, "tenders.bid");
  const [t, names, leads] = await Promise.all([
    orNotFound(getTender(db, actor, { id })),
    tenderStaffNames(actor),
    bid ? listTenderLeads(db, actor) : Promise.resolve([]),
  ]);
  const name = (userId: string | null) => (userId ? (names.get(userId) ?? null) : null);
  const p = t.participation;
  return (
    <TenderScreen
      can={{ decide: can(actor, "tenders.decide"), bid }}
      leads={leads.map((l) => ({ value: l.id, label: l.name }))}
      actions={{ decide: decideTenderAction, participation: saveParticipationAction }}
      tender={{
        id: t.id,
        version: t.version,
        ocid: t.ocid,
        title: t.title,
        description: t.description,
        buyer: t.buyerName,
        buyerIdno: t.buyerIdno,
        region: t.region,
        valueBani: baniText(t.valueBani),
        currency: t.currency,
        cpv: t.mainCpv,
        procurementMethod: t.procurementMethod,
        sourceStatus: [t.tenderStatus, t.statusDetails].filter(Boolean).join(" / ") || null,
        bidDeadline: iso(t.bidDeadline),
        enquiryDeadline: iso(t.enquiryDeadline),
        publishedAt: iso(t.publishedAt),
        open: t.open,
        matchedCpv: t.matchedCpv,
        matchedKeywords: t.matchedKeywords,
        decision: t.decision as TenderDecision,
        declineReason: t.declineReason as DeclineReason | null,
        decisionNote: t.decisionNote,
        decidedBy: name(t.decidedBy),
        decidedAt: iso(t.decidedAt),
        bidStatus: (p?.status ?? null) as ParticipationStatus | null,
        lots: t.lots.map((l) => ({
          id: l.id,
          title: l.title,
          valueBani: baniText(l.valueBani),
          currency: l.currency,
        })),
        items: t.items.map((i) => ({ description: i.description, cpv: i.cpv })),
        documents: t.documents.map((d) => ({ title: d.title, url: d.url })),
        awards: t.awards.map((a) => ({
          supplier: a.supplierName ?? a.supplierIdno ?? "—",
          won: a.status === "active",
          valueBani: baniText(a.valueBani),
          status: a.status,
        })),
        platforms: t.platforms,
        participation: p
          ? {
              version: p.version,
              status: p.status as ParticipationStatus,
              leadUserId: p.leadUserId,
              lead: name(p.leadUserId),
              platform: p.platform,
              guaranteeBani: baniText(p.guaranteeBani),
              guaranteeBank: p.guaranteeBank,
              guaranteeDueOn: p.guaranteeDueOn,
              submittedOn: p.submittedAt ? p.submittedAt.toISOString().slice(0, 10) : null,
              suggestedOutcome: p.suggestedOutcome as "won" | "lost" | null,
              notes: p.notes,
              questions: p.questions,
              lots: p.lots.map((l) => ({
                lotId: l.lotId,
                priceBani: baniText(l.priceBani),
                vatIncluded: l.vatIncluded,
              })),
            }
          : null,
      }}
    />
  );
}
