/**
 * Demo sales (M6 phase 8): after the register is loaded, `db:seed` adds seven
 * opportunities across the board (two leads, one qualified, one waiting for a
 * vendor specification, one offer waiting for approval, one won with its
 * contract waiting for Legal, one lost), so the sales, approvals, contracts and
 * milestones screens have something to show. Runs once: when a "Demo:"
 * opportunity exists it changes nothing. Everything goes through the real
 * services (authorized, validated, audited); all names are made up. The won
 * offer's project and Legal task are made by the worker from its event.
 */
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { type ObjectStorage, storeFile } from "../../src/modules/documents";
import { listElevators } from "../../src/modules/register";
import {
  approveOffer,
  createLead,
  draftOffer,
  getBoard,
  markLost,
  moveOpportunity,
  qualifyOpportunity,
  receiveSpec,
  requestSpec,
  submitOffer,
  updateOfferDraft,
  type VatPolicy,
} from "../../src/modules/sales";
import type { ActorContext } from "../../src/platform/actor";
import { addDays, todayInChisinau } from "../../src/platform/dates";

export const DEMO_SALES_PREFIX = "Demo:";

/** A one-page PDF standing in for a vendor's specification (made up). */
const SPEC_PDF = new TextEncoder().encode(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n" +
    "2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" +
    "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\n" +
    "trailer<</Root 1 0 R>>\n%%EOF\n",
);

const LINES = [
  {
    description: "Passenger lift 630 kg, 9 stops, automatic doors",
    quantity: "1",
    unit: "buc",
    unitPriceBani: 52_000_000n,
  },
  {
    description: "Installation and commissioning",
    quantity: "1",
    unit: "buc",
    unitPriceBani: 9_500_000n,
  },
  { description: "Guide rail T89", quantity: "28.5", unit: "m", unitPriceBani: 41_000n },
];

export interface DemoSalesResult {
  skipped: boolean;
  opportunities: number;
  offers: number;
}

export async function seedDemoSales(
  db: NodePgDatabase,
  actor: ActorContext,
  deps: { storage: ObjectStorage; vat: VatPolicy },
  now: Date = new Date(),
): Promise<DemoSalesResult> {
  const existing = await getBoard(db, actor, { q: DEMO_SALES_PREFIX, closedDays: 365 });
  if (existing.length > 0) return { skipped: true, opportunities: 0, offers: 0 };
  const today = todayInChisinau(now);
  const { items } = await listElevators(db, actor, { limit: 200, status: "active" });
  const distinct = [...new Map(items.map((e) => [e.buildingId, e])).values()];
  // Other sites than the demo projects take (the 4th to 6th), when there are enough.
  const sites = distinct.length >= 11 ? distinct.slice(6, 11) : distinct.slice(0, 5);
  if (sites.length < 5) throw new Error("load the demo register first");
  type Site = (typeof sites)[number];

  const lead = (title: string, prospectName: string, estimatedBani: bigint) =>
    createLead(db, actor, {
      title: `${DEMO_SALES_PREFIX} ${title}`,
      prospectName,
      prospectPhone: "+37369000000",
      source: "phone",
      estimatedBani,
    });
  async function qualified(title: string, site: Site): Promise<string> {
    const { id } = await lead(title, "Demo Prospect SRL", 60_000_000n);
    await qualifyOpportunity(db, actor, {
      id,
      version: 1,
      clientId: site.clientId,
      buildingId: site.buildingId,
    });
    return id;
  }
  async function withSpec(title: string, site: Site) {
    const id = await qualified(title, site);
    const spec = await requestSpec(db, actor, {
      opportunityId: id,
      vendorName: "Demo Lift Factory",
      requirements: "630 kg, 9 stops, shaft 1700 x 1800 mm, machine-room-less",
      neededBy: addDays(today, 7),
    });
    return { id, specId: spec.id };
  }
  async function submitted(title: string, site: Site) {
    const { id, specId } = await withSpec(title, site);
    const file = await storeFile(db, actor, deps.storage, {
      ownerModule: "sales",
      permission: "sales.write",
      originalName: "demo-vendor-specification.pdf",
      bytes: SPEC_PDF,
      allowedTypes: ["pdf"],
      maxBytes: 1_000_000,
    });
    await receiveSpec(db, actor, { id: specId, fileIds: [file.fileId] });
    const offer = await draftOffer(db, actor, { opportunityId: id });
    const { revision } = await updateOfferDraft(db, actor, {
      id: offer.id,
      revision: 1,
      lines: LINES,
      notes: "Delivery 10 to 12 weeks after the advance.",
    });
    const { grossBani } = await submitOffer(
      db,
      actor,
      { id: offer.id, revision },
      { vat: deps.vat },
    );
    return { offerId: offer.id, grossBani };
  }

  await lead("new residential block, 2 lifts", "Demo Construct SRL", 120_000_000n);
  await lead("hotel lift modernization", "Demo Hotel SRL", 45_000_000n);
  await qualified("office building, panoramic lift", sites[0]!);
  const waiting = await withSpec("clinic, bed lift", sites[1]!);
  await moveOpportunity(db, actor, {
    id: waiting.id,
    from: "qualified",
    stage: "specification",
    position: 0,
  });
  await submitted("school, accessible lift", sites[2]!);
  const won = await submitted("shopping centre, passenger lift", sites[3]!);
  const advance = (won.grossBani * 30n) / 100n;
  await approveOffer(db, actor, {
    id: won.offerId,
    milestones: [
      { label: "Avans la semnare", amountBani: advance, dueKind: "signing" },
      {
        label: "După montaj",
        amountBani: won.grossBani - advance,
        dueKind: "stage",
        dueStage: "installation",
      },
    ],
  });
  const lost = await qualified("warehouse cargo lift", sites[4]!);
  await markLost(db, actor, { id: lost, reason: "The client chose a cheaper supplier" });
  return { skipped: false, opportunities: 7, offers: 2 };
}
