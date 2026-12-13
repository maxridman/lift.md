import { getTranslations } from "next-intl/server";

import {
  getOpportunity,
  listOpportunityHistory,
  listSalesFiles,
  listSpecRequests,
  type OpportunityEvent,
  type OpportunityStage,
} from "@/modules/sales";
import { OpportunityScreen, type SpecView } from "@/modules/sales/ui/opportunity-screen";
import { OPPORTUNITY_TABS, type OpportunityTab } from "@/modules/sales/ui/view";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { orNotFound } from "../../../register/_lib";
import {
  attachSalesFilesAction,
  cancelSpecAction,
  markLostAction,
  qualifyOpportunityAction,
  receiveSpecAction,
  reopenOpportunityAction,
  requestSpecAction,
  updateOpportunityAction,
} from "../../actions";
import { ownerOptions, salesNames, salesReader, siteLabels, siteOptions } from "../../_lib";

export const dynamic = "force-dynamic";

/** One opportunity: details, vendor specifications and files, history (sales.read). */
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
  const [specs, files, events, names, owners, sites, labels] = await Promise.all([
    tab === "overview" ? listSpecRequests(db, actor, { id }) : [],
    tab === "overview" ? listSalesFiles(db, actor, { id }) : [],
    tab === "history" ? listOpportunityHistory(db, actor, { id, limit: 200 }) : [],
    salesNames(actor),
    canWrite ? ownerOptions(actor) : [],
    canWrite ? siteOptions(actor) : [],
    siteLabels(actor, o.buildingId ? [o.buildingId] : []),
  ]);
  const nameOf = (userId: string | null) => (userId ? (names.get(userId) ?? null) : null);
  const summary = await summarizer(locale);
  const fileView = (f: { id: string; name: string; mimeType: string; sizeBytes: number }) => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    sizeBytes: f.sizeBytes,
  });

  return (
    <OpportunityScreen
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
        ownerId: o.ownerId,
        owner: nameOf(o.ownerId),
        estimatedBani: o.estimatedBani,
        notes: o.notes,
        lostReason: o.lostReason,
      }}
      tab={tab}
      specs={specs.map((s) => ({
        id: s.id,
        vendorName: s.vendorName,
        requirements: s.requirements,
        neededBy: s.neededBy,
        status: s.status as SpecView["status"],
        requestedAt: s.requestedAt.toISOString(),
        requestedBy: nameOf(s.requestedBy),
        cancelReason: s.cancelReason,
        files: files.filter((f) => f.specRequestId === s.id).map(fileView),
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
      actions={{
        update: updateOpportunityAction,
        qualify: qualifyOpportunityAction,
        markLost: markLostAction,
        reopen: reopenOpportunityAction,
        requestSpec: requestSpecAction,
        receiveSpec: receiveSpecAction,
        cancelSpec: cancelSpecAction,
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
      case "spec.requested":
        return t("events.specRequested", { vendor: String(d.vendorName ?? "") });
      case "spec.received":
        return t("events.specReceived", { vendor: String(d.vendorName ?? "") });
      case "spec.cancelled":
        return t("events.specCancelled", {
          vendor: String(d.vendorName ?? ""),
          reason: String(d.reason ?? ""),
        });
      case "files.attached":
        return t("events.filesAttached", { count: Number(d.count ?? 0) });
      default:
        return t("events.other");
    }
  };
}
