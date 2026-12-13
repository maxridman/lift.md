import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ObjectStorage, type PdfRenderer, storeFile } from "@/modules/documents";
import { getClient } from "@/modules/register";
import { type ActorContext, authorize } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import type { Db } from "@/platform/db/transaction";
import { logger } from "@/platform/logger";

import { selectOpportunity } from "../db/opportunities";
import { attachOfferPdf, selectOffer, selectOfferLines } from "../db/offers";
import { offerHtml } from "../documents/offer-html";
import type { SupplierDetails, VatPolicy } from "../ports";

const READ = "sales.read" as const;
const PDF_MAX_BYTES = 10 * 1024 * 1024;

export const RENDER_OFFER_PDF_SUBSCRIBER = "sales.offer.render-pdf";

export type OfferPdfOutcome =
  "rendered" | "already_rendered" | "not_submitted" | "not_found" | "no_supplier";

/**
 * Renders a submitted offer version's PDF in the client's document language
 * and sets it once (M6 phase 5). Runs in the worker (`sales.offer.render-pdf`)
 * as an actor with sales.read and register.read, retried on failure. If two
 * runs race, the second attach loses and its file stays unreferenced.
 */
export async function renderOfferPdf(
  db: Db,
  ctx: ActorContext,
  deps: {
    storage: ObjectStorage;
    renderer: PdfRenderer;
    vat: VatPolicy;
    supplier: SupplierDetails;
  },
  input: { offerId: string },
): Promise<OfferPdfOutcome> {
  authorize(ctx, READ);
  const parsed = z.uuid().safeParse(input.offerId);
  if (!parsed.success) return "not_found";
  const offer = await selectOffer(db, parsed.data);
  if (!offer) return "not_found";
  if (offer.status === "draft" || offer.grossBani === null || !offer.submittedAt) {
    return "not_submitted";
  }
  if (offer.pdfFileId) return "already_rendered";
  const supplier = await deps.supplier.supplier(db);
  // Billing's company details are entered once in the billing settings; until then no PDF.
  if (!supplier) return "no_supplier";
  const opportunity = await selectOpportunity(db, offer.opportunityId);
  // A submitted offer always has a client (checked at submission); never retry without one.
  if (!opportunity?.clientId) return "not_found";
  const client = await getClient(db, ctx, opportunity.clientId);
  const building = client.buildings.find((b) => b.id === opportunity.buildingId);
  const lines = await selectOfferLines(db, [offer.id]);
  const taxed = lines.find((l) => l.vatTreatment === "standard" || l.vatTreatment === "reduced");
  const html = offerHtml({
    locale: offer.documentLocale === "ru" ? "ru" : "ro",
    number: offer.number,
    version: offer.version,
    issueDate: todayInChisinau(offer.submittedAt),
    validUntil: offer.validUntil,
    supplier,
    client: { legalName: client.legalName },
    site: building ? [building.addressLine, building.locality].filter(Boolean).join(", ") : "",
    title: opportunity.title,
    lines: lines.map((l) => ({
      description: l.description,
      quantity: l.quantity,
      unit: l.unit,
      unitPriceBani: l.unitPriceBani,
      netBani: l.netBani,
      vatBani: l.vatBani,
    })),
    netBani: offer.netBani!,
    vatBani: offer.vatBani!,
    grossBani: offer.grossBani,
    vatRateBp: taxed ? taxed.vatRateBp : null,
    exemptionText: taxed ? null : await deps.vat.legalBasis(db, offer.vatRuleId!),
    notes: offer.notes,
  });
  const bytes = await deps.renderer.render(html, { paper: "A4" });
  const stored = await storeFile(db, ctx, deps.storage, {
    ownerModule: "sales",
    permission: READ,
    originalName: `${offer.number}-v${offer.version}.pdf`,
    bytes,
    allowedTypes: ["pdf"],
    maxBytes: PDF_MAX_BYTES,
    // Rendered by Gotenberg from our own HTML: served without a malware scan (ADR-063).
    generated: true,
  });
  const attached = await db.transaction(async (tx) => {
    if (!(await attachOfferPdf(tx, offer.id, stored.fileId))) return false;
    await recordAudit(tx, ctx, {
      action: "sales.offer.attach_pdf",
      entityType: "offer",
      entityId: offer.id,
      before: null,
      after: { fileId: stored.fileId, sha256: stored.sha256 },
    });
    return true;
  });
  if (!attached)
    logger().warn({ offerId: offer.id, fileId: stored.fileId }, "offer PDF rendered twice");
  return attached ? "rendered" : "already_rendered";
}
