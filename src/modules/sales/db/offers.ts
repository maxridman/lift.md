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
  opts: { lock?: boolean } = {},
): Promise<MilestoneRow[]> {
  const query = db
    .select()
    .from(contractMilestone)
    .where(and(eq(contractMilestone.contractId, contractId)))
    .orderBy(asc(contractMilestone.position));
  return opts.lock ? query.for("update") : query;
}

/** The milestones due on signing of a contract and their statements (the prepayment, ADR-080). */
export async function selectSigningMilestones(db: DbExecutor, contractId: string) {
  return db
    .select({
      amountBani: contractMilestone.amountBani,
      statementId: contractMilestone.statementId,
    })
    .from(contractMilestone)
    .where(
      and(eq(contractMilestone.contractId, contractId), eq(contractMilestone.dueKind, "signing")),
    );
}

/** Changes a not-yet-due milestone's label, amount and date (optimistic on version). */
export async function updateMilestoneTerms(
  tx: Tx,
  m: {
    id: string;
    version: number;
    label: string;
    amountBani: bigint;
    dueOn: string | null;
    by: string;
    at: Date;
  },
): Promise<boolean> {
  const rows = await tx
    .update(contractMilestone)
    .set({
      label: m.label,
      amountBani: m.amountBani,
      dueOn: m.dueOn,
      version: m.version + 1,
      updatedBy: m.by,
      updatedAt: m.at,
    })
    .where(
      and(
        eq(contractMilestone.id, m.id),
        eq(contractMilestone.version, m.version),
        isNull(contractMilestone.statementId),
        isNull(contractMilestone.dueAt),
      ),
    )
    .returning({ id: contractMilestone.id });
  return rows.length === 1;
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
): Promise<{ id: string; opportunityId: string | null; offerNumber: string | null }[]> {
  if (!ids.length) return [];
  return db
    .select({
      id: salesContract.id,
      opportunityId: salesContract.opportunityId,
      offerNumber: offer.number,
    })
    .from(salesContract)
    .leftJoin(offer, eq(offer.id, salesContract.offerId))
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
      title: sql<string>`coalesce(${opportunity.title}, ${salesContract.title})`,
    })
    .from(salesContract)
    .leftJoin(offer, eq(offer.id, salesContract.offerId))
    .leftJoin(opportunity, eq(opportunity.id, salesContract.opportunityId))
    .where(eq(salesContract.id, id));
  return row;
}

/** Registration (M6 phase 7): set once, the trigger holds it. */
export async function markContractRegistered(
  tx: Tx,
  id: string,
  reg: { registerContractId: string; registeredBy: string; registeredAt: Date },
): Promise<void> {
  await tx
    .update(salesContract)
    .set({ status: "registered", ...reg })
    .where(eq(salesContract.id, id));
}

export async function selectContractOfProject(
  db: DbExecutor,
  projectId: string,
): Promise<SalesContractRow | undefined> {
  const [row] = await db
    .select()
    .from(salesContract)
    .where(eq(salesContract.projectId, projectId))
    .limit(1);
  return row;
}

/** Marks the not yet due milestones of one kind (and stage) due; returns those it marked. */
export async function markMilestonesDue(
  tx: Tx,
  contractId: string,
  due: { kind: "signing" } | { kind: "stage"; stage: string },
  at: Date,
): Promise<MilestoneRow[]> {
  return tx
    .update(contractMilestone)
    .set({ dueAt: at, updatedAt: at, version: sql`${contractMilestone.version} + 1` })
    .where(
      and(
        eq(contractMilestone.contractId, contractId),
        eq(contractMilestone.dueKind, due.kind),
        isNull(contractMilestone.dueAt),
        due.kind === "stage" ? eq(contractMilestone.dueStage, due.stage) : undefined,
      ),
    )
    .returning();
}

export interface ContractListRow extends SalesContractRow {
  /** The offer's number; null for a contract made by hand (ADR-082). */
  offerNumber: string | null;
  title: string;
}

/** Sales contracts, newest first (at most 500), with their offer number and title. */
export async function selectContracts(
  db: DbExecutor,
  f: { status?: string; id?: string },
): Promise<ContractListRow[]> {
  const rows = await db
    .select({
      c: salesContract,
      offerNumber: offer.number,
      title: sql<string>`coalesce(${opportunity.title}, ${salesContract.title})`,
    })
    .from(salesContract)
    .leftJoin(offer, eq(offer.id, salesContract.offerId))
    .leftJoin(opportunity, eq(opportunity.id, salesContract.opportunityId))
    .where(
      and(
        f.status ? eq(salesContract.status, f.status) : undefined,
        f.id ? eq(salesContract.id, f.id) : undefined,
      ),
    )
    .orderBy(desc(salesContract.createdAt))
    .limit(500);
  return rows.map((r) => ({ ...r.c, offerNumber: r.offerNumber, title: r.title }));
}

export interface MilestoneListRow extends MilestoneRow {
  clientId: string;
  opportunityId: string | null;
  offerNumber: string | null;
  registerContractId: string | null;
  contractStatus: string;
}

/** Milestones of live contracts for accounting (at most 1000), due ones first. */
export async function selectAllMilestones(
  db: DbExecutor,
  f: { contractIds?: readonly string[] } = {},
): Promise<MilestoneListRow[]> {
  const rows = await db
    .select({
      m: contractMilestone,
      clientId: salesContract.clientId,
      opportunityId: salesContract.opportunityId,
      offerNumber: offer.number,
      registerContractId: salesContract.registerContractId,
      contractStatus: salesContract.status,
    })
    .from(contractMilestone)
    .innerJoin(salesContract, eq(salesContract.id, contractMilestone.contractId))
    .leftJoin(offer, eq(offer.id, salesContract.offerId))
    .where(
      and(
        sql`${salesContract.status} <> 'cancelled'`,
        f.contractIds ? inArray(contractMilestone.contractId, [...f.contractIds]) : undefined,
      ),
    )
    .orderBy(
      sql`${contractMilestone.dueAt} DESC NULLS LAST`,
      desc(salesContract.createdAt),
      asc(contractMilestone.position),
    )
    .limit(1000);
  return rows.map((r) => ({
    ...r.m,
    clientId: r.clientId,
    opportunityId: r.opportunityId,
    offerNumber: r.offerNumber,
    registerContractId: r.registerContractId,
    contractStatus: r.contractStatus,
  }));
}

export interface MilestoneForBilling {
  id: string;
  label: string;
  amountBani: bigint;
  dueKind: string;
  dueOn: string | null;
  dueAt: Date | null;
  statementId: string | null;
  version: number;
  contractId: string;
  contractStatus: string;
  registerContractId: string | null;
  clientId: string;
  buildingId: string;
  opportunityId: string | null;
  /** `offer` or `manual` (ADR-082): a manual contract has no offer to compare VAT with. */
  origin: string;
  offerNumber: string | null;
  /** The VAT the approved offer priced with (all its lines share one rule). */
  offerVat: { treatment: string; rateBp: number } | null;
}

/** A milestone with its contract and offer, the milestone row locked (M8 issuing). */
export async function selectMilestoneForBilling(
  tx: Tx,
  id: string,
): Promise<MilestoneForBilling | undefined> {
  // Same lock order as updateMilestones: the contract (shared, so registration or a
  // cancellation waits), then the milestone. Separate queries: FOR UPDATE OF can't
  // name a schema-qualified table.
  const [ref] = await tx
    .select({ contractId: contractMilestone.contractId })
    .from(contractMilestone)
    .where(eq(contractMilestone.id, id));
  if (!ref) return undefined;
  await tx
    .select({ id: salesContract.id })
    .from(salesContract)
    .where(eq(salesContract.id, ref.contractId))
    .for("share");
  const [locked] = await tx
    .select({ id: contractMilestone.id })
    .from(contractMilestone)
    .where(eq(contractMilestone.id, id))
    .for("update");
  if (!locked) return undefined;
  const [row] = await tx
    .select({
      m: contractMilestone,
      contractStatus: salesContract.status,
      registerContractId: salesContract.registerContractId,
      clientId: salesContract.clientId,
      buildingId: salesContract.buildingId,
      opportunityId: salesContract.opportunityId,
      origin: salesContract.origin,
      offerId: offer.id,
      offerNumber: offer.number,
    })
    .from(contractMilestone)
    .innerJoin(salesContract, eq(salesContract.id, contractMilestone.contractId))
    .leftJoin(offer, eq(offer.id, salesContract.offerId))
    .where(eq(contractMilestone.id, id));
  if (!row) return undefined;
  const [line] = row.offerId
    ? await tx
        .select({ treatment: offerLine.vatTreatment, rateBp: offerLine.vatRateBp })
        .from(offerLine)
        .where(eq(offerLine.offerId, row.offerId))
        .limit(1)
    : [];
  return {
    id: row.m.id,
    label: row.m.label,
    amountBani: row.m.amountBani,
    dueKind: row.m.dueKind,
    dueOn: row.m.dueOn,
    dueAt: row.m.dueAt,
    statementId: row.m.statementId,
    version: row.m.version,
    contractId: row.m.contractId,
    contractStatus: row.contractStatus,
    registerContractId: row.registerContractId,
    clientId: row.clientId,
    buildingId: row.buildingId,
    opportunityId: row.opportunityId,
    origin: row.origin,
    offerNumber: row.offerNumber,
    offerVat: line ?? null,
  };
}

/** Sets the billing statement once, with the version bump in the same UPDATE (the guard allows only that). */
export async function setMilestoneStatement(
  tx: Tx,
  m: { id: string; version: number; statementId: string; by: string; at: Date },
): Promise<boolean> {
  const rows = await tx
    .update(contractMilestone)
    .set({
      statementId: m.statementId,
      version: m.version + 1,
      updatedBy: m.by,
      updatedAt: m.at,
    })
    .where(
      and(
        eq(contractMilestone.id, m.id),
        eq(contractMilestone.version, m.version),
        isNull(contractMilestone.statementId),
      ),
    )
    .returning({ id: contractMilestone.id });
  return rows.length === 1;
}

/** Milestones by id with their contract, for links from billing statements (CRM revision 2 PR E). */
export async function selectMilestoneContracts(
  db: DbExecutor,
  ids: readonly string[],
): Promise<{ id: string; contractId: string; label: string }[]> {
  if (!ids.length) return [];
  return db
    .select({
      id: contractMilestone.id,
      contractId: contractMilestone.contractId,
      label: contractMilestone.label,
    })
    .from(contractMilestone)
    .where(inArray(contractMilestone.id, [...ids]));
}

/** One milestone with its live contract's client, title and offer number (payment notices, ADR-086). */
export async function selectMilestoneWithContract(
  db: DbExecutor,
  milestoneId: string,
): Promise<(MilestoneListRow & { title: string | null; projectId: string | null }) | null> {
  const [r] = await db
    .select({
      m: contractMilestone,
      clientId: salesContract.clientId,
      opportunityId: salesContract.opportunityId,
      offerNumber: offer.number,
      registerContractId: salesContract.registerContractId,
      contractStatus: salesContract.status,
      title: salesContract.title,
      projectId: salesContract.projectId,
    })
    .from(contractMilestone)
    .innerJoin(salesContract, eq(salesContract.id, contractMilestone.contractId))
    .leftJoin(offer, eq(offer.id, salesContract.offerId))
    .where(eq(contractMilestone.id, milestoneId));
  if (!r) return null;
  const { m, ...contract } = r;
  return { ...m, ...contract };
}
