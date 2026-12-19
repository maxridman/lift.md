/**
 * Data access of the tenders module (ADR-095). Only this folder touches the
 * `tenders` schema.
 */
import {
  and,
  asc,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNull,
  lte,
  or,
  type SQL,
  sql,
} from "drizzle-orm";

import { type DbExecutor, likeEscape } from "@/platform/db/transaction";

import type { TenderDecision, TenderTab } from "../engine/tenders";
import { participation, participationLot, rule, setting, syncState, tender } from "./schema";

export type TenderRow = typeof tender.$inferSelect;
export type NewTenderRow = typeof tender.$inferInsert;
export type ParticipationRow = typeof participation.$inferSelect;
export type ParticipationLotRow = typeof participationLot.$inferSelect;
export type RuleRow = typeof rule.$inferSelect;
export type SettingRow = typeof setting.$inferSelect;
export type SyncStateRow = typeof syncState.$inferSelect;

/** Fields that come from the source and are replaced on every change. */
export type SourceFields = Omit<
  NewTenderRow,
  | "id"
  | "source"
  | "decision"
  | "declineReason"
  | "decisionNote"
  | "decidedBy"
  | "decidedAt"
  | "version"
  | "createdAt"
  | "updatedAt"
>;

type Lock = { lock?: boolean };

export async function selectTenderByOcid(
  db: DbExecutor,
  source: string,
  ocid: string,
  options: Lock = {},
): Promise<TenderRow | undefined> {
  const query = db
    .select()
    .from(tender)
    .where(and(eq(tender.source, source), eq(tender.ocid, ocid)));
  const rows = options.lock ? await query.for("update") : await query;
  return rows[0];
}

export async function selectTender(
  db: DbExecutor,
  id: string,
  options: Lock = {},
): Promise<TenderRow | undefined> {
  const query = db.select().from(tender).where(eq(tender.id, id));
  const rows = options.lock ? await query.for("update") : await query;
  return rows[0];
}

export async function insertTender(db: DbExecutor, row: NewTenderRow): Promise<void> {
  await db.insert(tender).values(row);
}

export async function updateTenderSource(
  db: DbExecutor,
  id: string,
  fields: SourceFields,
  at: Date,
): Promise<void> {
  await db
    .update(tender)
    .set({ ...fields, updatedAt: at })
    .where(eq(tender.id, id));
}

export async function updateDecision(
  db: DbExecutor,
  id: string,
  version: number,
  fields: Pick<
    NewTenderRow,
    "decision" | "declineReason" | "decisionNote" | "decidedBy" | "decidedAt"
  >,
  at: Date,
): Promise<boolean> {
  const rows = await db
    .update(tender)
    .set({ ...fields, version: sql`${tender.version} + 1`, updatedAt: at })
    .where(and(eq(tender.id, id), eq(tender.version, version)))
    .returning({ id: tender.id });
  return rows.length === 1;
}

function tabFilter(tab: TenderTab, now: Date): SQL | undefined {
  const suggested = eq(tender.decision, "suggested" satisfies TenderDecision);
  const participate = eq(tender.decision, "participate" satisfies TenderDecision);
  switch (tab) {
    case "suggestions":
      return and(suggested, gt(tender.openUntil, now));
    case "participating":
      // decideTender writes the participation with the decision; a missing row counts as preparing.
      return and(
        participate,
        sql`coalesce(${participation.status}, 'preparing') IN ('preparing', 'submitted')`,
      );
    case "declined":
      return eq(tender.decision, "declined" satisfies TenderDecision);
    case "closed":
      return or(
        and(suggested, or(isNull(tender.openUntil), lte(tender.openUntil, now))),
        and(participate, inArray(participation.status, ["won", "lost", "withdrawn"])),
      );
  }
}

export type TenderListRow = Pick<
  TenderRow,
  | "id"
  | "ocid"
  | "title"
  | "buyerName"
  | "region"
  | "valueBani"
  | "currency"
  | "mainCpv"
  | "bidDeadline"
  | "openUntil"
  | "tenderStatus"
  | "statusDetails"
  | "decision"
  | "declineReason"
  | "sourceChangedAt"
> & { participationStatus: string | null; leadUserId: string | null };

export async function selectTenders(
  db: DbExecutor,
  input: { tab: TenderTab; q: string | null; limit: number; now: Date },
): Promise<TenderListRow[]> {
  const pattern = input.q ? `%${likeEscape(input.q)}%` : null;
  const search = pattern
    ? or(ilike(tender.title, pattern), ilike(tender.buyerName, pattern), eq(tender.ocid, input.q!))
    : undefined;
  // Open tenders by nearest deadline; the rest newest first.
  const order =
    input.tab === "suggestions" || input.tab === "participating"
      ? [asc(tender.bidDeadline), desc(tender.sourceChangedAt)]
      : [desc(tender.sourceChangedAt)];
  return db
    .select({
      id: tender.id,
      ocid: tender.ocid,
      title: tender.title,
      buyerName: tender.buyerName,
      region: tender.region,
      valueBani: tender.valueBani,
      currency: tender.currency,
      mainCpv: tender.mainCpv,
      bidDeadline: tender.bidDeadline,
      openUntil: tender.openUntil,
      tenderStatus: tender.tenderStatus,
      statusDetails: tender.statusDetails,
      decision: tender.decision,
      declineReason: tender.declineReason,
      sourceChangedAt: tender.sourceChangedAt,
      participationStatus: participation.status,
      leadUserId: participation.leadUserId,
    })
    .from(tender)
    .leftJoin(participation, eq(participation.tenderId, tender.id))
    .where(and(tabFilter(input.tab, input.now), search))
    .orderBy(...order)
    .limit(input.limit);
}

export async function countTabs(db: DbExecutor, now: Date): Promise<Record<TenderTab, number>> {
  const count = async (tab: TenderTab) => {
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(tender)
      .leftJoin(participation, eq(participation.tenderId, tender.id))
      .where(tabFilter(tab, now));
    return row?.n ?? 0;
  };
  const [suggestions, participating, declined, closed] = await Promise.all([
    count("suggestions"),
    count("participating"),
    count("declined"),
    count("closed"),
  ]);
  return { suggestions, participating, declined, closed };
}

export async function selectParticipation(
  db: DbExecutor,
  tenderId: string,
  options: Lock = {},
): Promise<ParticipationRow | undefined> {
  const query = db.select().from(participation).where(eq(participation.tenderId, tenderId));
  const rows = options.lock ? await query.for("update") : await query;
  return rows[0];
}

export async function insertParticipation(
  db: DbExecutor,
  row: typeof participation.$inferInsert,
): Promise<void> {
  await db.insert(participation).values(row).onConflictDoNothing();
}

export async function updateParticipationRow(
  db: DbExecutor,
  tenderId: string,
  version: number,
  fields: Partial<typeof participation.$inferInsert>,
): Promise<boolean> {
  const rows = await db
    .update(participation)
    .set({ ...fields, version: sql`${participation.version} + 1` })
    .where(and(eq(participation.tenderId, tenderId), eq(participation.version, version)))
    .returning({ id: participation.tenderId });
  return rows.length === 1;
}

export async function setSuggestedOutcome(
  db: DbExecutor,
  tenderId: string,
  outcome: "won" | "lost" | null,
): Promise<void> {
  await db
    .update(participation)
    .set({ suggestedOutcome: outcome })
    .where(eq(participation.tenderId, tenderId));
}

export async function selectParticipationLots(
  db: DbExecutor,
  tenderId: string,
): Promise<ParticipationLotRow[]> {
  return db
    .select()
    .from(participationLot)
    .where(eq(participationLot.tenderId, tenderId))
    .orderBy(asc(participationLot.lotId));
}

/** Sets our lots and prices; there is no DELETE grant, so a dropped lot keeps its row with no price. */
export async function upsertParticipationLots(
  db: DbExecutor,
  tenderId: string,
  lots: readonly { lotId: string; priceBani: bigint | null; vatIncluded: boolean }[],
): Promise<void> {
  for (const lot of lots) {
    await db
      .insert(participationLot)
      .values({ tenderId, ...lot })
      .onConflictDoUpdate({
        target: [participationLot.tenderId, participationLot.lotId],
        set: { priceBani: lot.priceBani, vatIncluded: lot.vatIncluded },
      });
  }
}

export async function selectRules(db: DbExecutor): Promise<RuleRow[]> {
  return db.select().from(rule).orderBy(asc(rule.kind), asc(rule.value));
}

export async function selectRule(db: DbExecutor, id: string): Promise<RuleRow | undefined> {
  const rows = await db.select().from(rule).where(eq(rule.id, id));
  return rows[0];
}

/** Adds a rule, or switches an existing one (same kind and value, any case) back on; returns its id. */
export async function upsertRule(
  db: DbExecutor,
  row: { id: string; kind: string; value: string; createdBy: string | null; createdAt: Date },
): Promise<string> {
  // One statement, so two people adding the same word at once can't collide.
  // Raw SQL: the conflict target is the expression index (kind, lower(value)).
  const { rows } = await db.execute<{ id: string }>(sql`
    INSERT INTO ${rule} (id, kind, value, created_by, created_at)
    VALUES (${row.id}, ${row.kind}, ${row.value}, ${row.createdBy}, ${row.createdAt.toISOString()})
    ON CONFLICT (kind, lower(value)) DO UPDATE SET active = true
    RETURNING id`);
  return rows[0]!.id;
}

export async function setRuleActive(db: DbExecutor, id: string, active: boolean): Promise<void> {
  await db.update(rule).set({ active }).where(eq(rule.id, id));
}

export async function selectSetting(db: DbExecutor): Promise<SettingRow> {
  const [row] = await db.select().from(setting).where(eq(setting.id, 1));
  if (!row) throw new Error("tenders.setting row missing (migration 0097)");
  return row;
}

export async function updateSettingRow(
  db: DbExecutor,
  version: number,
  fields: Pick<SettingRow, "lookbackDays" | "platforms" | "updatedBy" | "updatedAt">,
): Promise<boolean> {
  const rows = await db
    .update(setting)
    .set({ ...fields, version: sql`${setting.version} + 1` })
    .where(and(eq(setting.id, 1), eq(setting.version, version)))
    .returning({ id: setting.id });
  return rows.length === 1;
}

export async function selectSyncState(
  db: DbExecutor,
  source: string,
  options: Lock = {},
): Promise<SyncStateRow> {
  const query = db.select().from(syncState).where(eq(syncState.source, source));
  const [row] = options.lock ? await query.for("update") : await query;
  if (!row) throw new Error(`tenders.sync_state row missing for ${source}`);
  return row;
}

/** Updates the run state; with `startedAt`, only while that run still holds the claim. */
export async function updateSyncState(
  db: DbExecutor,
  source: string,
  fields: Partial<typeof syncState.$inferInsert>,
  startedAt?: Date,
): Promise<boolean> {
  const rows = await db
    .update(syncState)
    .set(fields)
    .where(
      and(eq(syncState.source, source), startedAt ? eq(syncState.startedAt, startedAt) : undefined),
    )
    .returning({ source: syncState.source });
  return rows.length > 0;
}

/** Tenders we take part in that are still being prepared or submitted (deadline reminders). */
export async function selectActiveParticipations(db: DbExecutor): Promise<
  (Pick<TenderRow, "id" | "title" | "bidDeadline"> & {
    leadUserId: string | null;
    remindedDays: number | null;
  })[]
> {
  return db
    .select({
      id: tender.id,
      title: tender.title,
      bidDeadline: tender.bidDeadline,
      leadUserId: participation.leadUserId,
      remindedDays: participation.remindedDays,
    })
    .from(tender)
    .innerJoin(participation, eq(participation.tenderId, tender.id))
    .where(
      and(
        eq(tender.decision, "participate" satisfies TenderDecision),
        inArray(participation.status, ["preparing", "submitted"]),
      ),
    );
}

/** Records the deadline reminder sent (not a business change: no version, no audit). */
export async function setRemindedDays(
  db: DbExecutor,
  tenderId: string,
  days: number,
): Promise<void> {
  await db
    .update(participation)
    .set({ remindedDays: days })
    .where(eq(participation.tenderId, tenderId));
}

/** Suggestions added since a time and still open (the daily bell). */
export async function countNewSuggestions(db: DbExecutor, since: Date, now: Date): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(tender)
    .where(
      and(
        eq(tender.decision, "suggested" satisfies TenderDecision),
        gt(tender.createdAt, since),
        gt(tender.openUntil, now),
      ),
    );
  return row?.n ?? 0;
}
