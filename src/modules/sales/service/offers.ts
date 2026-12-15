import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { listPermissionHolders } from "@/modules/identity";
import { describeFiles, type FileSummary } from "@/modules/documents";
import { notifyUsers } from "@/modules/notifications";
import { getClient } from "@/modules/register";
import { actingUser, type ActorContext, authorize, can } from "@/platform/actor";
import { addDays, todayInChisinau } from "@/platform/dates";
import type { Db, Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit, markProcessed } from "@/platform/outbox";
import { Conflict, DomainError, NotFound } from "@/platform/problem";

import { lockBoard, type OpportunityRow, updateOpportunityRow } from "../db/opportunities";
import {
  type ApprovalQueueRow,
  insertMilestones,
  insertOffer,
  insertOfferLines,
  insertSalesContract,
  type MilestoneRow,
  nextOfferNumber,
  type OfferLineRow,
  type OfferRow,
  type SalesContractRow,
  selectContractsOfOffers,
  selectLatestOffer,
  selectMilestones,
  selectOffer,
  selectOfferLines,
  selectOpportunityOffers,
  selectSubmittedOffers,
  updateOfferRow,
} from "../db/offers";
import { countElevatorSpecs } from "../db/specs";
import { checkMilestones } from "../engine/milestones";
import { type OfferLineInput, priceOffer } from "../engine/offer";
import { isOpen, type OpportunityStage } from "../engine/pipeline";
import type { VatPolicy } from "../ports";
import {
  approveOfferSchema,
  draftOfferSchema,
  OFFER_BUILDING_TYPES,
  offerIdSchema,
  opportunityOffersSchema,
  returnOfferSchema,
  submitOfferSchema,
  updateOfferDraftSchema,
} from "../schemas";
import { recordOpportunityEvent } from "./history";
import { lockOpportunity, toColumnEnd } from "./opportunities";

/**
 * Offers and their approval (M6 phase 4, ADR-059). Sales drafts an offer for
 * a qualified opportunity, prices it with the building's installation-work
 * VAT rule and submits it; the administration manager approves it (setting
 * payment milestones, which makes a sales contract and wins the opportunity)
 * or returns it with a note, and sales drafts the next version. A submitted
 * version never changes (guard trigger in 0036).
 */
export type Offer = Omit<OfferRow, "draftLines"> & {
  draftLines: DraftLine[];
  /** The version's PDF once rendered (a verified sales file). */
  pdf: FileSummary | null;
  lines: OfferLineRow[];
  contract: (SalesContractRow & { milestones: MilestoneRow[] }) | null;
};
export type OfferAwaitingApproval = ApprovalQueueRow;

/** A draft line as stored (money as a digit string inside JSON). */
export interface DraftLine {
  description: string;
  quantity: string;
  unit: string;
  unitPriceBani: string;
}

export interface Deps {
  now?: () => Date;
  vat?: VatPolicy;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

const READ = "sales.read" as const;
const WRITE = "sales.write" as const;
const APPROVE = "sales.offer.approve" as const;

export const OFFER_SUBMITTED = "sales.offer.submitted.v1";
export const OFFER_APPROVED = "sales.offer.approved.v1";
export const NOTIFY_SUBMITTED_SUBSCRIBER = "sales.notify-offer-submitted";

class OfferRefused extends DomainError {
  constructor(code: string, status = 409) {
    super({ code, status });
  }
}

async function lockOpenOpportunity(tx: Tx, id: string): Promise<OpportunityRow> {
  const o = await lockOpportunity(tx, id);
  if (!isOpen(o.stage as OpportunityStage)) throw new OfferRefused("opportunity_closed");
  return o;
}

/** Locks an offer, then (in that order everywhere) nothing else: callers lock the opportunity first. */
async function lockOffer(tx: Tx, id: string): Promise<OfferRow> {
  const row = await selectOffer(tx, id, { lock: true });
  if (!row) throw new NotFound();
  return row;
}

/** Reads the offer's opportunity id without a lock, so the opportunity can be locked first. */
async function opportunityOf(db: Db, offerId: string): Promise<string> {
  const row = await selectOffer(db, offerId);
  if (!row) throw new NotFound();
  return row.opportunityId;
}

type BuildingType = (typeof OFFER_BUILDING_TYPES)[number];
interface Site {
  clientId: string | null;
  buildingId: string | null;
  buildingType: BuildingType;
  documentLocale: "ro" | "ru";
}

/**
 * The opportunity's client and building now, with the building type and
 * document language. A prospect (no client yet, ADR-082) has neither: the
 * offer's own building type and language stand in (`prospect`), and without
 * them the offer can't be priced.
 */
async function currentSite(
  db: Db,
  ctx: ActorContext,
  opportunityId: string,
  prospect?: { buildingType?: string; documentLocale?: string },
): Promise<Site> {
  const o = await db.transaction((tx) => lockOpenOpportunity(tx, opportunityId));
  if (!o.clientId || !o.buildingId) {
    const type = OFFER_BUILDING_TYPES.find((b) => b === prospect?.buildingType);
    if (!type) {
      throw new Conflict("building_type_required", [
        { path: "buildingType", code: "building_type_required" },
      ]);
    }
    return {
      clientId: null,
      buildingId: null,
      buildingType: type,
      documentLocale: prospect?.documentLocale === "ru" ? "ru" : "ro",
    };
  }
  // register.read: every staff role holds it.
  const client = await getClient(db, ctx, o.clientId);
  const building = client.buildings.find((b) => b.id === o.buildingId);
  if (!building) throw new OfferRefused("client_required");
  return {
    clientId: o.clientId,
    buildingId: o.buildingId,
    buildingType: building.type as BuildingType,
    documentLocale: client.documentLocale as "ro" | "ru",
  };
}

function toDraftLines(value: unknown): DraftLine[] {
  return Array.isArray(value) ? (value as DraftLine[]) : [];
}

function auditTotals(o: {
  netBani: bigint | null;
  vatBani: bigint | null;
  grossBani: bigint | null;
}) {
  return {
    netBani: o.netBani?.toString() ?? null,
    vatBani: o.vatBani?.toString() ?? null,
    grossBani: o.grossBani?.toString() ?? null,
  };
}

/**
 * Starts an offer: version 1, or, after a returned version, the next version
 * of the same offer with its lines (the returned one becomes superseded).
 */
export async function draftOffer(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof draftOfferSchema>,
  deps: Deps = {},
): Promise<{ id: string; version: number }> {
  authorize(ctx, WRITE);
  const data = draftOfferSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  const site = await currentSite(db, ctx, data.opportunityId, data);
  const id = newId();
  return db.transaction(async (tx) => {
    const o = await lockOpenOpportunity(tx, data.opportunityId);
    if (o.clientId !== site.clientId || o.buildingId !== site.buildingId) {
      throw new OfferRefused("stale_opportunity");
    }
    const latest = await selectLatestOffer(tx, o.id);
    if (latest && (latest.status === "draft" || latest.status === "submitted")) {
      throw new OfferRefused("offer_live");
    }
    if (latest && latest.status === "approved") throw new OfferRefused("opportunity_closed");
    let draftLines: DraftLine[] = [];
    if (latest) {
      // Returned: the next version starts from the returned lines.
      draftLines = (await selectOfferLines(tx, [latest.id])).map((l) => ({
        description: l.description,
        quantity: l.quantity,
        unit: l.unit,
        unitPriceBani: l.unitPriceBani.toString(),
      }));
      await updateOfferRow(tx, latest.id, { status: "superseded" }, by, at);
    }
    const number = latest?.number ?? (await nextOfferNumber(tx));
    const version = (latest?.version ?? 0) + 1;
    await insertOffer(tx, {
      id,
      opportunityId: o.id,
      number,
      version,
      status: "draft",
      buildingType: site.buildingType,
      documentLocale: site.documentLocale,
      // A first version is valid 30 days by default (plan question 8); editable while a draft.
      validUntil: latest ? latest.validUntil : addDays(todayInChisinau(at), 30),
      notes: latest?.notes ?? null,
      draftLines,
      createdBy: by,
      createdAt: at,
      updatedBy: by,
      updatedAt: at,
    });
    await recordAudit(tx, ctx, {
      action: "sales.offer.draft",
      entityType: "offer",
      entityId: id,
      before: latest ? { supersedes: latest.id, version: latest.version } : null,
      after: { opportunityId: o.id, number, version, buildingType: site.buildingType },
    });
    await recordOpportunityEvent(tx, ctx, {
      opportunityId: o.id,
      type: "offer.drafted",
      data: { offerId: id, number, version },
      at,
    });
    return { id, version };
  });
}

/** Saves a draft's lines, validity and notes (optimistic: the caller's revision). */
export async function updateOfferDraft(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof updateOfferDraftSchema>,
  deps: Deps = {},
): Promise<{ revision: number }> {
  authorize(ctx, WRITE);
  const data = updateOfferDraftSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  const opportunityId = await opportunityOf(db, data.id);
  return db.transaction(async (tx) => {
    await lockOpenOpportunity(tx, opportunityId);
    const old = await lockOffer(tx, data.id);
    if (old.status !== "draft") throw new OfferRefused("offer_not_draft");
    if (old.revision !== data.revision) throw new OfferRefused("stale_offer");
    const draftLines: DraftLine[] = data.lines.map((l) => ({
      description: l.description,
      quantity: l.quantity,
      unit: l.unit,
      unitPriceBani: l.unitPriceBani.toString(),
    }));
    await updateOfferRow(
      tx,
      old.id,
      { draftLines, validUntil: data.validUntil ?? null, notes: data.notes },
      by,
      at,
    );
    await recordAudit(tx, ctx, {
      action: "sales.offer.update",
      entityType: "offer",
      entityId: old.id,
      before: { lines: toDraftLines(old.draftLines).length, validUntil: old.validUntil },
      after: { lines: draftLines.length, validUntil: data.validUntil ?? null },
    });
    return { revision: old.revision + 1 };
  });
}

/**
 * Prices the draft with the building's installation-work VAT rule for today,
 * freezes its lines and sends it for approval. Needs at least one received
 * vendor specification. The opportunity moves to the Offer column.
 */
export async function submitOffer(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof submitOfferSchema>,
  deps: Deps = {},
): Promise<{ grossBani: bigint }> {
  authorize(ctx, WRITE);
  const data = submitOfferSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  if (!deps.vat) throw new Error("submitOffer needs the VatPolicy port");
  const vat = deps.vat;
  const draft = await selectOffer(db, data.id);
  if (!draft) throw new NotFound();
  const opportunityId = draft.opportunityId;
  // The building's type and the client's language as they are now (accounting may have
  // corrected them since the draft began): they decide the VAT and the PDF language.
  // A prospect's offer keeps the type and language it was drafted with.
  const site = await currentSite(db, ctx, opportunityId, draft);
  return db.transaction(async (tx) => {
    await lockBoard(tx);
    const o = await lockOpenOpportunity(tx, opportunityId);
    if (o.clientId !== site.clientId || o.buildingId !== site.buildingId) {
      throw new OfferRefused("stale_opportunity");
    }
    const old = await lockOffer(tx, data.id);
    if (old.status !== "draft") throw new OfferRefused("offer_not_draft");
    if (old.revision !== data.revision) throw new OfferRefused("stale_offer");
    const lines = toDraftLines(old.draftLines);
    if (lines.length === 0) throw new OfferRefused("offer_empty");
    if ((await countElevatorSpecs(tx, o.id)) === 0) throw new OfferRefused("spec_required");
    const rule = await vat.projectWorkRule(tx, site.buildingType, todayInChisinau(at));
    if (!rule) throw new OfferRefused("vat_rule_missing");
    let priced;
    try {
      priced = priceOffer(
        lines.map<OfferLineInput>((l) => ({ ...l, unitPriceBani: BigInt(l.unitPriceBani) })),
        { ruleId: rule.id, treatment: rule.treatment, rateBp: rule.rateBp },
      );
    } catch (e) {
      if (e instanceof RangeError && e.message === "offer_too_large") {
        throw new OfferRefused("offer_too_large", 422);
      }
      throw e;
    }
    if (priced.grossBani === 0n) throw new OfferRefused("offer_zero_total");
    await insertOfferLines(
      tx,
      priced.lines.map((l) => ({
        offerId: old.id,
        position: l.position,
        description: l.description,
        quantity: l.quantity,
        unit: l.unit,
        unitPriceBani: l.unitPriceBani,
        netBani: l.netBani,
        vatTreatment: l.vatTreatment,
        vatRateBp: l.vatRateBp,
        vatBani: l.vatBani,
      })),
    );
    await updateOfferRow(
      tx,
      old.id,
      {
        status: "submitted",
        buildingType: site.buildingType,
        documentLocale: site.documentLocale,
        vatRuleId: rule.id,
        netBani: priced.netBani,
        vatBani: priced.vatBani,
        grossBani: priced.grossBani,
        submittedBy: by,
        submittedAt: at,
      },
      by,
      at,
    );
    if (o.stage !== "offer") {
      const position = await toColumnEnd(tx, o, "offer");
      await updateOpportunityRow(tx, o.id, { stage: "offer", position }, by, at);
      await recordOpportunityEvent(tx, ctx, {
        opportunityId: o.id,
        type: "opportunity.moved",
        data: { from: o.stage, to: "offer" },
        at,
      });
    }
    await recordAudit(tx, ctx, {
      action: "sales.offer.submit",
      entityType: "offer",
      entityId: old.id,
      before: { status: "draft" },
      after: {
        status: "submitted",
        buildingType: site.buildingType,
        vatRuleId: rule.id,
        ...auditTotals(priced),
      },
    });
    await recordOpportunityEvent(tx, ctx, {
      opportunityId: o.id,
      type: "offer.submitted",
      data: { offerId: old.id, number: old.number, version: old.version },
      at,
    });
    await emit(tx, ctx, {
      type: OFFER_SUBMITTED,
      aggregateType: "offer",
      aggregateId: old.id,
      payload: {
        offerId: old.id,
        opportunityId: o.id,
        number: old.number,
        version: old.version,
        submittedBy: by,
      },
    });
    return { grossBani: priced.grossBani };
  });
}

/** Tells the offer's owner and submitter about a decision (they hold sales.read). */
async function notifyDecision(
  tx: Tx,
  ctx: ActorContext,
  o: OpportunityRow,
  offer: OfferRow,
  decision: "approved" | "returned",
  by: string,
) {
  if (!can(ctx, READ)) return;
  const userIds = [...new Set([o.ownerId, offer.submittedBy].filter((u): u is string => !!u))];
  await notifyUsers(tx, ctx, {
    template: "sales.offer.decided",
    userIds: userIds.filter((u) => u !== by),
    data: { opportunityId: o.id, number: offer.number, decision },
  });
}

/**
 * Approves a submitted version with its payment milestones (they must add up
 * to the offer's total): the offer becomes a sales contract waiting for Legal
 * to register it, and the opportunity is won. Once per offer.
 */
export async function approveOffer(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof approveOfferSchema>,
  deps: Deps = {},
): Promise<{ contractId: string }> {
  authorize(ctx, APPROVE);
  const data = approveOfferSchema.parse(input);
  const by = actingUser(ctx, APPROVE);
  const at = clock(deps);
  const opportunityId = await opportunityOf(db, data.id);
  // A prospect's offer needs its client first (sales adds it on the lead, ADR-082),
  // on a building of the type the offer was priced for.
  const site = await currentSite(db, ctx, opportunityId, { buildingType: "residential" });
  const contractId = newId();
  await db.transaction(async (tx) => {
    await lockBoard(tx);
    const o = await lockOpenOpportunity(tx, opportunityId);
    const old = await lockOffer(tx, data.id);
    if (old.status !== "submitted") throw new OfferRefused("offer_not_submitted");
    if (!o.clientId || !o.buildingId) throw new OfferRefused("client_required");
    if (o.clientId !== site.clientId || o.buildingId !== site.buildingId) {
      throw new OfferRefused("stale_opportunity");
    }
    if (site.buildingType !== old.buildingType) throw new OfferRefused("building_type_mismatch");
    const plan = data.milestones.map((m) => ({
      label: m.label,
      amountBani: m.amountBani,
      dueKind: m.dueKind,
      dueStage: m.dueStage ?? null,
      dueOn: m.dueOn ?? null,
    }));
    const check = checkMilestones(plan, old.grossBani!);
    if (!check.ok) {
      throw new Conflict(check.code, [
        {
          path: check.index === undefined ? "milestones" : `milestones.${check.index}`,
          code: check.code,
        },
      ]);
    }
    await updateOfferRow(
      tx,
      old.id,
      { status: "approved", decidedBy: by, decidedAt: at, decisionNote: data.note },
      by,
      at,
    );
    await insertSalesContract(tx, {
      id: contractId,
      offerId: old.id,
      opportunityId: o.id,
      clientId: o.clientId!,
      buildingId: o.buildingId!,
      totalGrossBani: old.grossBani!,
      createdBy: by,
      createdAt: at,
    });
    await insertMilestones(
      tx,
      plan.map((m, position) => ({
        id: newId(),
        contractId,
        position,
        ...m,
        createdBy: by,
        createdAt: at,
        updatedBy: by,
        updatedAt: at,
      })),
    );
    const position = await toColumnEnd(tx, o, "won");
    await updateOpportunityRow(tx, o.id, { stage: "won", position, closedAt: at }, by, at);
    await recordAudit(tx, ctx, {
      action: "sales.offer.approve",
      entityType: "offer",
      entityId: old.id,
      before: { status: "submitted" },
      after: {
        status: "approved",
        contractId,
        grossBani: old.grossBani!.toString(),
        milestones: plan.map((m) => ({ ...m, amountBani: m.amountBani.toString() })),
      },
      reason: data.note ?? undefined,
    });
    await recordOpportunityEvent(tx, ctx, {
      opportunityId: o.id,
      type: "offer.approved",
      data: { offerId: old.id, number: old.number, version: old.version, contractId },
      at,
    });
    await emit(tx, ctx, {
      type: OFFER_APPROVED,
      aggregateType: "offer",
      aggregateId: old.id,
      payload: {
        offerId: old.id,
        contractId,
        opportunityId: o.id,
        clientId: o.clientId!,
        buildingId: o.buildingId!,
        number: old.number,
        title: o.title,
        approvedBy: by,
      },
    });
    await notifyDecision(tx, ctx, o, old, "approved", by);
  });
  return { contractId };
}

/** Returns a submitted version to sales with a note; sales drafts the next version. */
export async function returnOffer(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof returnOfferSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, APPROVE);
  const data = returnOfferSchema.parse(input);
  const by = actingUser(ctx, APPROVE);
  const at = clock(deps);
  const opportunityId = await opportunityOf(db, data.id);
  await db.transaction(async (tx) => {
    const o = await lockOpenOpportunity(tx, opportunityId);
    const old = await lockOffer(tx, data.id);
    if (old.status !== "submitted") throw new OfferRefused("offer_not_submitted");
    await updateOfferRow(
      tx,
      old.id,
      { status: "returned", decidedBy: by, decidedAt: at, decisionNote: data.note },
      by,
      at,
    );
    await recordAudit(tx, ctx, {
      action: "sales.offer.return",
      entityType: "offer",
      entityId: old.id,
      before: { status: "submitted" },
      after: { status: "returned" },
      reason: data.note,
    });
    await recordOpportunityEvent(tx, ctx, {
      opportunityId: o.id,
      type: "offer.returned",
      data: { offerId: old.id, number: old.number, version: old.version, note: data.note },
      at,
    });
    await notifyDecision(tx, ctx, o, old, "returned", by);
  });
}

async function withDetails(db: Db, ctx: ActorContext, rows: OfferRow[]): Promise<Offer[]> {
  const ids = rows.map((r) => r.id);
  const pdfIds = rows.flatMap((r) => (r.pdfFileId ? [r.pdfFileId] : []));
  const [lines, contracts, pdfs] = await Promise.all([
    selectOfferLines(db, ids),
    selectContractsOfOffers(db, ids),
    pdfIds.length
      ? describeFiles(db, ctx, { fileIds: pdfIds }, { ownerModule: "sales", permission: READ })
      : [],
  ]);
  const milestones = new Map(
    await Promise.all(
      contracts.map(async (c) => [c.id, await selectMilestones(db, c.id)] as const),
    ),
  );
  return rows.map((r) => {
    const contract = contracts.find((c) => c.offerId === r.id);
    return {
      ...r,
      draftLines: toDraftLines(r.draftLines),
      pdf: pdfs.find((f) => f.id === r.pdfFileId) ?? null,
      lines: lines.filter((l) => l.offerId === r.id),
      contract: contract ? { ...contract, milestones: milestones.get(contract.id) ?? [] } : null,
    };
  });
}

/** Every version on an opportunity, newest first, with lines and the contract if approved. */
export async function listOffers(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof opportunityOffersSchema>,
): Promise<Offer[]> {
  authorize(ctx, READ);
  const { opportunityId } = opportunityOffersSchema.parse(input);
  return withDetails(db, ctx, await selectOpportunityOffers(db, opportunityId));
}

export async function getOffer(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof offerIdSchema>,
): Promise<Offer> {
  authorize(ctx, READ);
  const { id } = offerIdSchema.parse(input);
  const row = await selectOffer(db, id);
  if (!row) throw new NotFound();
  return (await withDetails(db, ctx, [row]))[0]!;
}

/** Submitted offers waiting for a decision (the approver's queue). */
export async function listOffersAwaitingApproval(
  db: Db,
  ctx: ActorContext,
): Promise<OfferAwaitingApproval[]> {
  authorize(ctx, READ);
  return selectSubmittedOffers(db);
}

const submittedPayload = z.object({
  opportunityId: z.uuid(),
  number: z.string().regex(/^OF-[0-9]{4,}$/),
  submittedBy: z.uuid(),
});

/**
 * Worker side of a submitted offer (`sales.notify-offer-submitted`): tells
 * whoever approves offers, except the submitter, once per event. Runs as the
 * worker because the submitter may not list who approves.
 */
export async function notifyOfferSubmitted(
  db: Db,
  ctx: ActorContext,
  job: { eventId: string; payload: unknown },
): Promise<"notified" | "duplicate"> {
  authorize(ctx, APPROVE);
  const data = submittedPayload.parse(job.payload);
  return db.transaction(async (tx) => {
    if (!(await markProcessed(tx, NOTIFY_SUBMITTED_SUBSCRIBER, job.eventId))) return "duplicate";
    const holders = await listPermissionHolders(tx, ctx, { permission: APPROVE });
    await notifyUsers(tx, ctx, {
      template: "sales.offer.submitted",
      userIds: holders.filter((id) => id !== data.submittedBy),
      data: { opportunityId: data.opportunityId, number: data.number },
    });
    return "notified";
  });
}
