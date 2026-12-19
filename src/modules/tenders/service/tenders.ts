/**
 * Public tenders in the CRM (ADR-095, Max 2026-12-19): the list of
 * suggestions, the procurement department's Participate or Decline
 * (`tenders.decide`), and the participation it fills in (`tenders.bid`).
 * Every change writes an audit row in the same transaction.
 */
import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { listStaff } from "@/modules/identity";
import { type ActorContext, actingUser, authorize, can } from "@/platform/actor";
import { type DbExecutor, inTransaction } from "@/platform/db/transaction";
import { Conflict, NotFound } from "@/platform/problem";

import {
  countTabs,
  insertParticipation,
  type ParticipationLotRow,
  type ParticipationRow,
  selectParticipation,
  selectParticipationLots,
  selectSetting,
  selectTender,
  selectTenders,
  type TenderListRow,
  type TenderRow,
  updateDecision,
  updateParticipationRow,
  upsertParticipationLots,
} from "../db/tenders";
import type { TenderTab } from "../engine/tenders";
import {
  decideTenderSchema,
  listTendersSchema,
  saveParticipationSchema,
  tenderIdSchema,
} from "../schemas";
import { WHOLE_TENDER_LOT } from "./sync";

const READ = "tenders.read" as const;
const DECIDE = "tenders.decide" as const;
const BID = "tenders.bid" as const;

export interface Deps {
  now?: () => Date;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

export type TenderLotView = {
  id: string;
  title: string;
  status: string | null;
  valueBani: bigint | null;
  currency: string | null;
};
export type TenderDocumentView = { title: string; url: string; type: string | null };
export type TenderAwardView = {
  status: string | null;
  supplierName: string | null;
  supplierIdno: string | null;
  valueBani: bigint | null;
  lotIds: string[];
};

export type TenderDetail = Omit<TenderRow, "lots" | "items" | "documents" | "awards"> & {
  lots: TenderLotView[];
  items: { description: string; cpv: string | null; lotId: string | null }[];
  documents: TenderDocumentView[];
  awards: TenderAwardView[];
  participation: (ParticipationRow & { lots: ParticipationLotRow[] }) | null;
  platforms: string[];
  /** Whether the tender is open for bids now. */
  open: boolean;
};

export type TenderList = { rows: TenderListRow[]; counts: Record<TenderTab, number> };

const asArray = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? (value as Record<string, unknown>[]) : [];
const str = (value: unknown): string | null => (typeof value === "string" ? value : null);
const baniOf = (value: unknown): bigint | null =>
  typeof value === "string" && /^[0-9]{1,18}$/.test(value) ? BigInt(value) : null;

/** Turns the stored source snapshot back into typed views; only https document links are kept. */
function detailOf(row: TenderRow): Omit<TenderDetail, "participation" | "platforms" | "open"> {
  return {
    ...row,
    lots: asArray(row.lots).map((l) => ({
      id: String(l.id),
      title: str(l.title) ?? "",
      status: str(l.status),
      valueBani: baniOf(l.valueBani),
      currency: str(l.currency),
    })),
    items: asArray(row.items).map((i) => ({
      description: str(i.description) ?? "",
      cpv: str(i.cpv),
      lotId: str(i.lotId),
    })),
    documents: asArray(row.documents).flatMap((d) => {
      const url = str(d.url);
      return url?.startsWith("https://")
        ? [{ title: str(d.title) || url, url, type: str(d.type) }]
        : [];
    }),
    awards: asArray(row.awards).map((a) => ({
      status: str(a.status),
      supplierName: str(a.supplierName),
      supplierIdno: str(a.supplierIdno),
      valueBani: baniOf(a.valueBani),
      lotIds: Array.isArray(a.lotIds)
        ? a.lotIds.filter((x): x is string => typeof x === "string")
        : [],
    })),
  };
}

export async function listTenders(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof listTendersSchema>,
  deps: Deps = {},
): Promise<TenderList> {
  authorize(ctx, READ);
  const { tab, q, limit } = listTendersSchema.parse(input);
  const now = clock(deps);
  const [rows, counts] = await Promise.all([
    selectTenders(db, { tab, q, limit, now }),
    countTabs(db, now),
  ]);
  return { rows, counts };
}

export async function getTender(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof tenderIdSchema>,
  deps: Deps = {},
): Promise<TenderDetail> {
  authorize(ctx, READ);
  const { id } = tenderIdSchema.parse(input);
  const row = await selectTender(db, id);
  if (!row) throw new NotFound();
  const [participation, lots, setting] = await Promise.all([
    selectParticipation(db, id),
    selectParticipationLots(db, id),
    selectSetting(db),
  ]);
  return {
    ...detailOf(row),
    participation: participation ? { ...participation, lots } : null,
    platforms: setting.platforms,
    open: row.openUntil !== null && row.openUntil > clock(deps),
  };
}

function decisionFields(data: z.output<typeof decideTenderSchema>, by: string, now: Date) {
  if (data.decision === "suggested") {
    return {
      decision: data.decision,
      declineReason: null,
      decisionNote: null,
      decidedBy: null,
      decidedAt: null,
    };
  }
  return {
    decision: data.decision,
    declineReason: data.decision === "declined" ? data.reason : null,
    decisionNote: data.note,
    decidedBy: by,
    decidedAt: now,
  };
}

/** Participate, Decline with a reason, or back to Suggested; a submitted bid can't be declined. */
export async function decideTender(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof decideTenderSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, DECIDE);
  const data = decideTenderSchema.parse(input);
  const by = actingUser(ctx);
  const now = clock(deps);
  await inTransaction(db, async (tx) => {
    const row = await selectTender(tx, data.id, { lock: true });
    if (!row) throw new NotFound();
    if (row.version !== data.version) throw new Conflict("stale_tender");
    const participation = await selectParticipation(tx, row.id, { lock: true });
    if (data.decision !== "participate" && participation && participation.status !== "preparing") {
      throw new Conflict("tender_already_submitted");
    }
    const fields = decisionFields(data, by, now);
    if (!(await updateDecision(tx, row.id, row.version, fields, now))) {
      throw new Conflict("stale_tender");
    }
    if (data.decision === "participate" && !participation) {
      await insertParticipation(tx, {
        tenderId: row.id,
        leadUserId: can(ctx, BID) ? by : null,
        createdBy: by,
        createdAt: now,
        updatedBy: by,
        updatedAt: now,
      });
    }
    await recordAudit(tx, ctx, {
      action: `tenders.tender.${data.decision === "suggested" ? "undecided" : data.decision}`,
      entityType: "tender",
      entityId: row.id,
      before: { decision: row.decision, declineReason: row.declineReason },
      after: { decision: fields.decision, declineReason: fields.declineReason },
      ...(fields.decisionNote ? { reason: fields.decisionNote } : {}),
    });
  });
}

/** A day alone is stored at noon UTC, which is the same day in Chisinau. */
const submittedAtOf = (value: string | null | undefined): Date | null =>
  value ? new Date(value.length === 10 ? `${value}T12:00:00Z` : value) : null;

/** The procurement department's participation: lead, lots and prices, guarantee, platform, status. */
async function assertLead(db: DbExecutor, ctx: ActorContext, userId: string): Promise<void> {
  const staff = await listStaff(db, ctx, { permission: BID });
  if (!staff.some((s) => s.id === userId)) {
    throw new Conflict("tender_lead_no_access", [
      { path: "leadUserId", code: "tender_lead_no_access" },
    ]);
  }
}

export async function saveParticipation(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof saveParticipationSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, BID);
  const data = saveParticipationSchema.parse(input);
  const by = actingUser(ctx);
  const now = clock(deps);
  await inTransaction(db, async (tx) => {
    // Tender row first, then participation: the same lock order as decideTender.
    const row = await selectTender(tx, data.id, { lock: true });
    if (!row) throw new NotFound();
    if (row.decision !== "participate") throw new Conflict("tender_not_participating");
    const before = await selectParticipation(tx, row.id, { lock: true });
    if (!before) throw new Conflict("tender_not_participating");
    if (before.version !== data.version) throw new Conflict("stale_participation");
    // Only a new lead must work with tenders; a lead who left can stay until changed.
    if (data.leadUserId && data.leadUserId !== before.leadUserId) {
      await assertLead(tx, ctx, data.leadUserId);
    }
    const lotIds = new Set([WHOLE_TENDER_LOT, ...detailOf(row).lots.map((l) => l.id)]);
    if (data.lots.some((l) => !lotIds.has(l.lotId))) {
      throw new Conflict("tender_unknown_lot", [{ path: "lots", code: "tender_unknown_lot" }]);
    }
    const fields = {
      status: data.status,
      leadUserId: data.leadUserId ?? null,
      platform: data.platform,
      guaranteeBani: data.guaranteeBani ?? null,
      guaranteeBank: data.guaranteeBank,
      guaranteeDueOn: data.guaranteeDueOn ?? null,
      submittedAt: submittedAtOf(data.submittedAt),
      notes: data.notes,
      questions: data.questions,
      updatedBy: by,
      updatedAt: now,
    };
    if (!(await updateParticipationRow(tx, row.id, before.version, fields))) {
      throw new Conflict("stale_participation");
    }
    await upsertParticipationLots(
      tx,
      row.id,
      data.lots.map((l) => ({
        lotId: l.lotId,
        priceBani: l.priceBani ?? null,
        vatIncluded: l.vatIncluded,
      })),
    );
    await recordAudit(tx, ctx, {
      action: "tenders.participation.saved",
      entityType: "tender",
      entityId: row.id,
      before: { status: before.status, leadUserId: before.leadUserId, platform: before.platform },
      after: {
        status: fields.status,
        leadUserId: fields.leadUserId,
        platform: fields.platform,
        lots: data.lots.map((l) => ({
          lotId: l.lotId,
          priceBani: l.priceBani?.toString() ?? null,
        })),
      },
    });
  });
}

/** Staff who can fill in a participation (the lead picker). */
export async function listTenderLeads(
  db: DbExecutor,
  ctx: ActorContext,
): Promise<{ id: string; name: string }[]> {
  authorize(ctx, BID);
  return (await listStaff(db, ctx, { permission: BID })).map(({ id, name }) => ({ id, name }));
}
