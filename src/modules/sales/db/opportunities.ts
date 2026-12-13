import { and, asc, desc, eq, gt, gte, ilike, inArray, lt, or, sql, type SQL } from "drizzle-orm";

import { type DbExecutor, likeEscape, type Tx } from "@/platform/db/transaction";

import type { OpportunityStage } from "../engine/pipeline";
import { opportunity, opportunityEvent } from "./schema";

/**
 * Data access for opportunities and their history (M6 phase 1). Positions
 * are dense per board column (0, 1, 2, ...). Every change to them runs under
 * the board lock, so two moves never interleave.
 */

export type OpportunityRow = typeof opportunity.$inferSelect;
export type OpportunityEventRow = typeof opportunityEvent.$inferSelect;

/** One sales board: every change of a column's order takes this lock first. */
export async function lockBoard(tx: Tx): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('sales.board'))`);
}

/** OP-0001, OP-0002, ... from a sequence (a rolled-back create leaves a gap). */
export async function nextOpportunityNumber(tx: Tx): Promise<string> {
  const { rows } = await tx.execute<{ n: string }>(
    sql`SELECT nextval('sales.opportunity_number_seq')::text AS n`,
  );
  return `OP-${rows[0]!.n.padStart(4, "0")}`;
}

export async function insertOpportunity(tx: Tx, row: typeof opportunity.$inferInsert) {
  await tx.insert(opportunity).values(row);
}

export async function selectOpportunity(
  db: DbExecutor,
  id: string,
  opts: { lock?: boolean } = {},
): Promise<OpportunityRow | undefined> {
  const query = db.select().from(opportunity).where(eq(opportunity.id, id));
  const [row] = await (opts.lock ? query.for("update") : query);
  return row;
}

export type OpportunityChange = Partial<
  Pick<
    OpportunityRow,
    | "title"
    | "stage"
    | "position"
    | "prospectName"
    | "prospectPhone"
    | "prospectEmail"
    | "source"
    | "clientId"
    | "buildingId"
    | "ownerId"
    | "estimatedBani"
    | "notes"
    | "lostReason"
    | "closedAt"
  >
>;

export async function updateOpportunityRow(
  tx: Tx,
  id: string,
  set: OpportunityChange,
  by: string,
  at: Date,
): Promise<void> {
  await tx
    .update(opportunity)
    .set({ ...set, updatedBy: by, updatedAt: at, version: sql`${opportunity.version} + 1` })
    .where(eq(opportunity.id, id));
}

export async function countColumn(tx: Tx, stage: OpportunityStage): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(opportunity)
    .where(eq(opportunity.stage, stage));
  return row?.n ?? 0;
}

/** Closes the gap an opportunity leaves in its column. */
export async function closeGap(tx: Tx, stage: OpportunityStage, position: number) {
  await tx
    .update(opportunity)
    .set({ position: sql`${opportunity.position} - 1` })
    .where(and(eq(opportunity.stage, stage), gt(opportunity.position, position)));
}

/** Opens a gap at `position` in a column. */
export async function openGap(tx: Tx, stage: OpportunityStage, position: number) {
  await tx
    .update(opportunity)
    .set({ position: sql`${opportunity.position} + 1` })
    .where(and(eq(opportunity.stage, stage), gte(opportunity.position, position)));
}

export interface BoardFilter {
  ownerId?: string;
  /** Number, title or prospect name. */
  q?: string;
  /** Won and lost opportunities closed on or after this time. */
  closedSince: Date;
}

/** The board: open columns in full, closed columns since a date, in column order. */
export async function selectBoard(db: DbExecutor, f: BoardFilter): Promise<OpportunityRow[]> {
  const where: SQL[] = [
    or(
      inArray(opportunity.stage, ["lead", "qualified", "specification", "offer"]),
      gte(opportunity.closedAt, f.closedSince),
    )!,
  ];
  if (f.ownerId) where.push(eq(opportunity.ownerId, f.ownerId));
  if (f.q) {
    const like = `%${likeEscape(f.q)}%`;
    where.push(
      or(
        ilike(opportunity.number, like),
        ilike(opportunity.title, like),
        ilike(opportunity.prospectName, like),
      )!,
    );
  }
  return db
    .select()
    .from(opportunity)
    .where(and(...where))
    .orderBy(asc(opportunity.stage), asc(opportunity.position))
    .limit(1000);
}

/** Opportunities of one client (for the client page), newest first. */
export async function selectClientOpportunities(
  db: DbExecutor,
  clientId: string,
): Promise<OpportunityRow[]> {
  return db
    .select()
    .from(opportunity)
    .where(eq(opportunity.clientId, clientId))
    .orderBy(desc(opportunity.createdAt))
    .limit(100);
}

export async function insertOpportunityEvent(
  db: DbExecutor,
  row: typeof opportunityEvent.$inferInsert,
) {
  await db.insert(opportunityEvent).values(row);
}

/** History newest first; `before` pages by event id. */
export async function selectOpportunityEvents(
  db: DbExecutor,
  opportunityId: string,
  opts: { before?: number; limit: number },
): Promise<OpportunityEventRow[]> {
  return db
    .select()
    .from(opportunityEvent)
    .where(
      and(
        eq(opportunityEvent.opportunityId, opportunityId),
        opts.before !== undefined ? lt(opportunityEvent.id, opts.before) : undefined,
      ),
    )
    .orderBy(desc(opportunityEvent.id))
    .limit(opts.limit);
}
