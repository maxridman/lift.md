import { getTranslations } from "next-intl/server";

import { vatPolicy } from "@/composition";
import {
  getOpportunity,
  listElevatorSpecs,
  listOffers,
  listOpportunityHistory,
  listSalesFiles,
  listSpecRequests,
  type OpportunityEvent,
  type OpportunityStage,
} from "@/modules/sales";
import { type OfferView, OffersPanel } from "@/modules/sales/ui/offers-panel";
import {
  ElevatorSpecSummary,
  type ElevatorSpecView,
  type VendorRequestView,
} from "@/modules/sales/ui/elevator-spec-card";
import { OPPORTUNITY_TABS, type OpportunityTab } from "@/modules/sales/ui/view";
import { can } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import { getDb } from "@/platform/db";

import { orNotFound } from "../../../register/_lib";
import {
  addElevatorSpecAction,
  approveOfferAction,
  attachSalesFilesAction,
  draftOfferAction,
  markLostAction,
  qualifyOpportunityAction,
  removeElevatorSpecAction,
  reopenOpportunityAction,
  returnOfferAction,
  submitOfferAction,
  updateElevatorSpecAction,
  updateOfferDraftAction,
  updateOpportunityAction,
} from "../../actions";
import { ownerOptions, salesNames, salesReader, siteLabels, siteOptions } from "../../_lib";
import { OpportunityView } from "./opportunity-view";

export const dynamic = "force-dynamic";

/** One opportunity: details, the client's elevator specification and files, history (sales.read). */
export default async function OpportunityPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { locale, id } = await params;
  const query = await searchParams;
  const actor = await salesReader(locale);
  const db = getDb();
  const o = await orNotFound(getOpportunity(db, actor, { id }));
  const tab: OpportunityTab = OPPORTUNITY_TABS.includes(query.tab as OpportunityTab)
    ? (query.tab as OpportunityTab)
    : "overview";
  const canWrite = can(actor, "sales.write");
  const [elevatorSpecs, requests, files, events, names, owners, sites, labels, offers] =
    await Promise.all([
      tab === "history" ? [] : listElevatorSpecs(db, actor, { id }),
      tab === "overview" ? listSpecRequests(db, actor, { id }) : [],
      tab === "overview" ? listSalesFiles(db, actor, { id }) : [],
      tab === "history" ? listOpportunityHistory(db, actor, { id, limit: 200 }) : [],
      salesNames(actor),
      canWrite ? ownerOptions(actor) : [],
      canWrite ? siteOptions(actor) : [],
      siteLabels(actor, o.buildingId ? [o.buildingId] : []),
      tab === "offers" ? listOffers(db, actor, { opportunityId: id }) : [],
    ]);
  const draft = offers.find((x) => x.status === "draft");
  // Today's installation-work VAT for the draft's building, for its live totals.
  const vat = draft
    ? await db.transaction((tx) =>
        vatPolicy.projectWorkRule(
          tx,
          draft.buildingType as "residential" | "commercial",
          todayInChisinau(new Date()),
        ),
      )
    : undefined;
  const nameOf = (userId: string | null) => (userId ? (names.get(userId) ?? null) : null);
  const specViews = elevatorSpecs.map((s): ElevatorSpecView => ({
    id: s.id,
    version: s.version,
    quantity: s.quantity,
    kind: s.kind,
    loadKg: s.loadKg,
    speed: s.speed,
    stops: s.stops,
    travelHeightMm: s.travelHeightMm,
    shaftWidthMm: s.shaftWidthMm,
    shaftDepthMm: s.shaftDepthMm,
    pitDepthMm: s.pitDepthMm,
    headroomMm: s.headroomMm,
    machineRoom: s.machineRoom,
    doorType: s.doorType,
    doorWidthMm: s.doorWidthMm,
    cabinFinish: s.cabinFinish,
    notes: s.notes,
  }));
  const summary = await summarizer(locale);
  const fileView = (f: { id: string; name: string; mimeType: string; sizeBytes: number }) => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    sizeBytes: f.sizeBytes,
  });

  return (
    <OpportunityView
      canAddClient={
        canWrite && can(actor, "register.client.write") && can(actor, "register.building.write")
      }
      canLookup={can(actor, "companydir.read")}
      opportunity={{
        id: o.id,
        number: o.number,
        title: o.title,
        stage: o.stage as OpportunityStage,
        version: o.version,
        site: o.clientId && o.buildingId ? `${o.clientId}:${o.buildingId}` : null,
        siteLabel: o.buildingId ? (labels.get(o.buildingId)?.label ?? null) : null,
        prospectName: o.prospectName,
        prospectPhone: o.prospectPhone,
        prospectEmail: o.prospectEmail,
        source: o.source,
        projectStage: o.projectStage,
        buildingStage: o.buildingStage,
        ownerId: o.ownerId,
        owner: nameOf(o.ownerId),
        estimatedBani: o.estimatedBani,
        notes: o.notes,
        lostReason: o.lostReason,
      }}
      tab={tab}
      specs={specViews}
      vendorRequests={requests.map((r): VendorRequestView => ({
        id: r.id,
        vendorName: r.vendorName,
        requirements: r.requirements,
        status: r.status as VendorRequestView["status"],
        requestedAt: r.requestedAt.toISOString(),
        requestedBy: nameOf(r.requestedBy),
        files: files.filter((f) => f.specRequestId === r.id).map(fileView),
      }))}
      files={files.filter((f) => f.specRequestId === null).map(fileView)}
      history={events.map((e) => ({
        id: e.id,
        at: e.at.toISOString(),
        actor: nameOf(e.actorId) ?? e.actorLabel,
        summary: summary(e),
      }))}
      sites={sites}
      owners={owners}
      canWrite={canWrite}
      offers={
        tab === "offers" ? (
          <div className="flex flex-col gap-6">
            <ElevatorSpecSummary specs={specViews} />
            <OffersPanel
              opportunityId={o.id}
              offers={offers.map((x): OfferView => ({
                id: x.id,
                number: x.number,
                version: x.version,
                status: x.status as OfferView["status"],
                revision: x.revision,
                validUntil: x.validUntil,
                notes: x.notes,
                lines:
                  x.status === "draft"
                    ? x.draftLines.map((l) => ({
                        description: l.description,
                        quantity: l.quantity,
                        unit: l.unit,
                        unitPriceBani: BigInt(l.unitPriceBani),
                        netBani: 0n,
                        vatBani: 0n,
                      }))
                    : x.lines.map((l) => ({
                        description: l.description,
                        quantity: l.quantity,
                        unit: l.unit,
                        unitPriceBani: l.unitPriceBani,
                        netBani: l.netBani,
                        vatBani: l.vatBani,
                      })),
                netBani: x.netBani,
                vatBani: x.vatBani,
                grossBani: x.grossBani,
                submittedAt: x.submittedAt?.toISOString() ?? null,
                submittedBy: nameOf(x.submittedBy),
                decidedAt: x.decidedAt?.toISOString() ?? null,
                decidedBy: nameOf(x.decidedBy),
                decisionNote: x.decisionNote,
                pdf: x.pdf ? fileView(x.pdf) : null,
                contract: x.contract
                  ? {
                      status: x.contract.status as NonNullable<OfferView["contract"]>["status"],
                      projectId: can(actor, "projects.read") ? x.contract.projectId : null,
                      milestones: x.contract.milestones.map((m) => ({
                        label: m.label,
                        amountBani: m.amountBani,
                        dueKind: m.dueKind,
                        dueStage: m.dueStage,
                        dueOn: m.dueOn,
                      })),
                    }
                  : null,
              }))}
              vat={vat ? { ruleId: vat.id, treatment: vat.treatment, rateBp: vat.rateBp } : null}
              canDraft={canWrite && o.stage !== "won" && o.stage !== "lost"}
              prospect={!o.clientId}
              canWrite={canWrite && o.stage !== "won" && o.stage !== "lost"}
              canApprove={can(actor, "sales.offer.approve")}
              actions={{
                draft: draftOfferAction,
                update: updateOfferDraftAction,
                submit: submitOfferAction,
                approve: approveOfferAction,
                return: returnOfferAction,
              }}
            />
          </div>
        ) : null
      }
      actions={{
        update: updateOpportunityAction,
        qualify: qualifyOpportunityAction,
        markLost: markLostAction,
        reopen: reopenOpportunityAction,
        addSpec: addElevatorSpecAction,
        updateSpec: updateElevatorSpecAction,
        removeSpec: removeElevatorSpecAction,
        attach: attachSalesFilesAction,
      }}
    />
  );
}

/** One line of history in the page's language. */
async function summarizer(locale: string) {
  const t = await getTranslations({ locale, namespace: "sales" });
  const stage = (value: unknown) => {
    const key = `stages.${String(value)}`;
    return typeof value === "string" && t.has(key) ? t(key as "stages.lead") : "";
  };
  return (e: OpportunityEvent): string => {
    const d = (e.data ?? {}) as Record<string, unknown>;
    switch (e.type) {
      case "opportunity.created":
        return t("events.created", { number: String(d.number ?? "") });
      case "opportunity.updated":
        return t("events.updated");
      case "opportunity.qualified":
        return t("events.qualified");
      case "opportunity.moved":
        return t("events.moved", { from: stage(d.from), to: stage(d.to) });
      case "opportunity.lost":
        return t("events.lost", { reason: String(d.reason ?? "") });
      case "opportunity.reopened":
        return t("events.reopened", { to: stage(d.to), reason: String(d.reason ?? "") });
      case "elevator_spec.added":
        return t("events.elevatorSpecAdded", { quantity: Number(d.quantity ?? 1) });
      case "elevator_spec.updated":
        return t("events.elevatorSpecUpdated");
      case "elevator_spec.removed":
        return t("events.elevatorSpecRemoved", { quantity: Number(d.quantity ?? 1) });
      // Vendor requests (M6) are history only since CRM revision 2 (ADR-079):
      // nothing writes these events now, old opportunities still show them.
      case "spec.requested":
        return t("events.specRequested", { vendor: String(d.vendorName ?? "") });
      case "spec.received":
        return t("events.specReceived", { vendor: String(d.vendorName ?? "") });
      case "spec.cancelled":
        return t("events.specCancelled", {
          vendor: String(d.vendorName ?? ""),
          reason: String(d.reason ?? ""),
        });
      case "offer.drafted":
        return t("events.offerDrafted", {
          number: String(d.number ?? ""),
          version: Number(d.version ?? 1),
        });
      case "offer.submitted":
        return t("events.offerSubmitted", {
          number: String(d.number ?? ""),
          version: Number(d.version ?? 1),
        });
      case "offer.approved":
        return t("events.offerApproved", {
          number: String(d.number ?? ""),
          version: Number(d.version ?? 1),
        });
      case "offer.returned":
        return t("events.offerReturned", {
          number: String(d.number ?? ""),
          version: Number(d.version ?? 1),
          note: String(d.note ?? ""),
        });
      case "contract.registered":
        return t("events.contractRegistered", { number: String(d.number ?? "") });
      case "milestone.due":
        return t("events.milestoneDue", { count: Number(d.count ?? 0) });
      case "contract.project_linked":
        return t("events.contractProjectLinked");
      case "milestone.billed":
        return t("events.milestoneBilled", {
          label: String(d.label ?? ""),
          number: String(d.number ?? ""),
        });
      case "milestone.changed":
        return t("events.milestoneChanged", {
          count: Number(d.count ?? 0),
          reason: String(d.reason ?? ""),
        });
      case "files.attached":
        return t("events.filesAttached", { count: Number(d.count ?? 0) });
      default:
        return t("events.other");
    }
  };
}
