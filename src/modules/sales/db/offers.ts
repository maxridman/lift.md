import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import { contractMilestone, offer, offerLine, opportunity, salesContract } from "./schema";

/** Data access for offers, sales contracts and milestones (phase 4). Services authorize first. */

export type OfferRow = typeof offer.$inferSelect;
export type OfferLineRow = typeof offerLine.$inferSelect;
export type SalesContractRow = typeof salesContract.$inferSelect;
export type MilestoneRow = typeof contractMilestone.$inferSelect;

export async function nextOfferNumber(tx: Tx): Promise<string> {
  const { rows } = await tx.execute<{ n: string }>(
    sql`SELECT nextval('sales.offer_number_seq')::text AS n`,
  );
  return `OF-${rows[0]!.n.padStart(4, "0")}`;
}

export async function insertOffer(tx: Tx, row: typeof offer.$inferInsert) {
  await tx.insert(offer).values(row);
}

export async function selectOffer(
  db: DbExecutor,
  id: string,
  opts: { lock?: boolean } = {},
): Promise<OfferRow | undefined> {
  const q = db.select().from(offer).where(eq(offer.id, id));
  const [row] = opts.lock ? await q.for("update") : await q;
  return row;
}

/** The newest version on an opportunity (locked: drafting a new version reads it). */
export async function selectLatestOffer(
  tx: Tx,
  opportunityId: string,
): Promise<OfferRow | undefined> {
  const [row] = await tx
    .select()
    .from(offer)
    .where(eq(offer.opportunityId, opportunityId))
    .orderBy(desc(offer.version))
    .limit(1)
    .for("update");
  return row;
}

export async function selectOpportunityOffers(
  db: DbExecutor,
  opportunityId: string,
): Promise<OfferRow[]> {
  return db
    .select()
    .from(offer)
    .where(eq(offer.opportunityId, opportunityId))
    .orderBy(desc(offer.version));
}

export type OfferChange = Partial<
  Omit<typeof offer.$inferInsert, "id" | "opportunityId" | "number" | "version" | "createdBy">
>;

/** Updates an offer and bumps its revision (optimistic check for draft edits). */
export async function updateOfferRow(
  tx: Tx,
  id: string,
  set: OfferChange,
  by: string,
  at: Date,
): Promise<void> {
  await tx
    .update(offer)
    .set({ ...set, updatedBy: by, updatedAt: at, revision: sql`${offer.revision} + 1` })
    .where(eq(offer.id, id));
}

export async function insertOfferLines(tx: Tx, rows: (typeof offerLine.$inferInsert)[]) {
  if (rows.length) await tx.insert(offerLine).values(rows);
}

export async function selectOfferLines(
  db: DbExecutor,
  offerIds: readonly string[],
): Promise<OfferLineRow[]> {
  if (!offerIds.length) return [];
  return db
    .select()
    .from(offerLine)
    .where(inArray(offerLine.offerId, [...offerIds]))
    .orderBy(asc(offerLine.offerId), asc(offerLine.position));
}

export interface ApprovalQueueRow {
  id: string;
  number: string;
  version: number;
  opportunityId: string;
  opportunityNumber: string;
  title: string;
  clientId: string | null;
  grossBani: bigint | null;
  submittedBy: string | null;
  submittedAt: Date | null;
}

/** Offers waiting for a decision, oldest first. */
export async function selectSubmittedOffers(db: DbExecutor): Promise<ApprovalQueueRow[]> {
  return db
    .select({
      id: offer.id,
      number: offer.number,
      version: offer.version,
      opportunityId: offer.opportunityId,
      opportunityNumber: opportunity.number,
      title: opportunity.title,
      clientId: opportunity.clientId,
      grossBani: offer.grossBani,
      submittedBy: offer.submittedBy,
      submittedAt: offer.submittedAt,
    })
    .from(offer)
    .innerJoin(opportunity, eq(opportunity.id, offer.opportunityId))
    .where(eq(offer.status, "submitted"))
    .orderBy(asc(offer.submittedAt))
    .limit(500);
}

export async function insertSalesContract(tx: Tx, row: typeof salesContract.$inferInsert) {
  await tx.insert(salesContract).values(row);
}

export async function selectContractsOfOffers(
  db: DbExecutor,
  offerIds: readonly string[],
): Promise<SalesContractRow[]> {
  if (!offerIds.length) return [];
  return db
    .select()
    .from(salesContract)
    .where(inArray(salesContract.offerId, [...offerIds]));
}

export async function insertMilestones(tx: Tx, rows: (typeof contractMilestone.$inferInsert)[]) {
  if (rows.length) await tx.insert(contractMilestone).values(rows);
}

export async function selectMilestones(
  db: DbExecutor,
  contractId: string,
): Promise<MilestoneRow[]> {
  return db
    .select()
    .from(contractMilestone)
    .where(and(eq(contractMilestone.contractId, contractId)))
    .orderBy(asc(contractMilestone.position));
}

/** Sets a version's PDF once; false when another run set it first. */
export async function attachOfferPdf(tx: Tx, id: string, fileId: string): Promise<boolean> {
  const rows = await tx
    .update(offer)
    .set({ pdfFileId: fileId })
    .where(and(eq(offer.id, id), isNull(offer.pdfFileId)))
    .returning({ id: offer.id });
  return rows.length === 1;
}

export async function selectSalesContract(
  db: DbExecutor,
  id: string,
  opts: { lock?: boolean } = {},
): Promise<SalesContractRow | undefined> {
  const query = db.select().from(salesContract).where(eq(salesContract.id, id));
  // "no key update": a project insert referencing the contract only takes a key-share lock.
  const [row] = await (opts.lock ? query.for("no key update") : query);
  return row;
}

/** Contracts with their offer number, for links from other modules. */
export async function selectContractLinks(
  db: DbExecutor,
  ids: readonly string[],
): Promise<{ id: string; opportunityId: string; offerNumber: string }[]> {
  if (!ids.length) return [];
  return db
    .select({
      id: salesContract.id,
      opportunityId: salesContract.opportunityId,
      offerNumber: offer.number,
    })
    .from(salesContract)
    .innerJoin(offer, eq(offer.id, salesContract.offerId))
    .where(inArray(salesContract.id, [...ids]));
}

/** Links the contract's project once (M6 phase 6); false when it already has one. */
export async function setContractProject(tx: Tx, id: string, projectId: string): Promise<boolean> {
  const rows = await tx
    .update(salesContract)
    .set({ projectId })
    .where(and(eq(salesContract.id, id), isNull(salesContract.projectId)))
    .returning({ id: salesContract.id });
  return rows.length === 1;
}

/** What the project hand-off needs from a contract, read from the record, not the event. */
export async function selectContractForProject(db: DbExecutor, id: string) {
  const [row] = await db
    .select({
      id: salesContract.id,
      status: salesContract.status,
      opportunityId: salesContract.opportunityId,
      clientId: salesContract.clientId,
      buildingId: salesContract.buildingId,
      offerNumber: offer.number,
      approvedBy: offer.decidedBy,
      title: opportunity.title,
    })
    .from(salesContract)
    .innerJoin(offer, eq(offer.id, salesContract.offerId))
    .innerJoin(opportunity, eq(opportunity.id, salesContract.opportunityId))
    .where(eq(salesContract.id, id));
  return row;
}
