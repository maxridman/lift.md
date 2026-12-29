import { eq, sql } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import { actAddress, coversQuarter, inList } from "./statements";
import {
  companyProfile,
  invoice,
  invoiceLine,
  invoiceStatement,
  statement,
  statementVersion,
} from "./schema";

/*
 * Approval, numbering and the month's invoices (M2 phase 8, ADR-052).
 * Callers hold the exclusive period lock; rows are locked in the order of
 * docs/DATABASE.md section 5: statement, version, lines, invoice.
 */

const LIVE = sql`('approved','uploaded','exported','signed','delivered')`;

export interface ApprovalCandidate {
  statementId: string;
  contractId: string;
  /** Null: an act for the whole contract (ADR-115). */
  buildingId: string | null;
  clientId: string;
  number: string | null;
  needsRegeneration: boolean;
  liveVersionId: string | null;
  draft: {
    id: string;
    /** Set on a correction (phase 9): only a correction may replace a live version. */
    correctsVersionId: string | null;
    inputsHash: string;
    warnings: { code: string; ref: string }[];
    snapshot: Record<string, unknown>;
    address: string | null;
    totalBani: bigint;
  };
}

/** The month's statements with a draft, locked; all of them or the given ids. */
export async function selectApprovalCandidates(
  tx: Tx,
  month: string,
  statementIds?: readonly string[],
): Promise<ApprovalCandidate[]> {
  if (statementIds !== undefined && statementIds.length === 0) return [];
  const filter = statementIds === undefined ? sql`` : sql`AND s.id IN (${inList(statementIds)})`;
  const { rows } = await tx.execute<{
    id: string;
    contract_id: string;
    building_id: string | null;
    address: string | null;
    client_id: string;
    number: string | null;
    needs_regeneration: boolean;
    live_version_id: string | null;
    corrects_version_id: string | null;
    draft_id: string;
    inputs_hash: string;
    warnings: { code: string; ref: string }[];
    snapshot: Record<string, unknown>;
    total_bani: string;
  }>(sql`
    SELECT s.id, s.contract_id, s.building_id, ${actAddress("s", "d")} AS address, s.client_id, s.number, s.needs_regeneration, s.live_version_id,
           d.corrects_version_id, d.id AS draft_id, d.inputs_hash, d.warnings, d.snapshot, d.total_bani::text AS total_bani
      FROM billing.statement s
      JOIN billing.statement_version d ON d.statement_id = s.id AND d.status = 'draft'
     WHERE s.period_month = ${month}::date AND s.source = 'period' ${filter}
     ORDER BY s.id
       FOR NO KEY UPDATE OF s`);
  return rows.map((r) => ({
    statementId: r.id,
    contractId: r.contract_id,
    buildingId: r.building_id,
    clientId: r.client_id,
    number: r.number,
    needsRegeneration: r.needs_regeneration,
    liveVersionId: r.live_version_id,
    draft: {
      id: r.draft_id,
      correctsVersionId: r.corrects_version_id,
      inputsHash: r.inputs_hash,
      warnings: r.warnings,
      snapshot: r.snapshot,
      address: r.address,
      totalBani: BigInt(r.total_bani),
    },
  }));
}

/**
 * Reserves `count` consecutive numbers of a sequence and returns the first.
 * The row lock lasts until commit, so concurrent approvals queue and a
 * rollback gives the numbers back: no gaps.
 */
export async function reserveNumbers(
  tx: Tx,
  name: string,
  year: number,
  count: number,
): Promise<number> {
  const { rows } = await tx.execute<{ first: number }>(sql`
    INSERT INTO billing.doc_sequence (name, year, next_value) VALUES (${name}, ${year}, ${count + 1})
    ON CONFLICT (name, year) DO UPDATE SET next_value = billing.doc_sequence.next_value + ${count}
    RETURNING next_value - ${count} AS first`);
  return Number(rows[0]!.first);
}

export async function supersedeVersion(tx: Tx, versionId: string, by: string, at: Date) {
  await tx
    .update(statementVersion)
    .set({ status: "superseded", updatedBy: by, updatedAt: at })
    .where(eq(statementVersion.id, versionId));
}

export async function approveVersion(
  tx: Tx,
  v: {
    id: string;
    issueDate: string;
    dueDate: string;
    snapshot: Record<string, unknown>;
    by: string;
    at: Date;
  },
) {
  await tx
    .update(statementVersion)
    .set({
      status: "approved",
      issueDate: v.issueDate,
      dueDate: v.dueDate,
      snapshot: v.snapshot,
      approvedBy: v.by,
      approvedAt: v.at,
      updatedBy: v.by,
      updatedAt: v.at,
    })
    .where(eq(statementVersion.id, v.id));
}

export async function setStatementLive(
  tx: Tx,
  s: {
    id: string;
    number: string;
    issueDate: string;
    dueDate: string;
    liveVersionId: string;
    totalBani: bigint;
    by: string;
    at: Date;
  },
) {
  await tx
    .update(statement)
    .set({
      number: s.number,
      issueDate: s.issueDate,
      dueDate: s.dueDate,
      liveVersionId: s.liveVersionId,
      totalBani: s.totalBani,
      needsRegeneration: false,
      inputsStale: false,
      updatedBy: s.by,
      updatedAt: s.at,
    })
    .where(eq(statement.id, s.id));
}

export async function setNeedsRegeneration(
  tx: Tx,
  statementIds: readonly string[],
  by: string,
  at: Date,
) {
  if (statementIds.length === 0) return;
  await tx.execute(sql`
    UPDATE billing.statement SET needs_regeneration = true, updated_by = ${by}, updated_at = ${at}
     WHERE id IN (${inList(statementIds)})`);
}

/** Live versions of a client's month, with their lines summed per kind and VAT rule. */
export async function selectInvoiceSources(tx: Tx, clientId: string, month: string) {
  const { rows } = await tx.execute<{
    version_id: string;
    number: string;
    kind: string;
    vat_rule_id: string;
    vat_treatment: string;
    vat_rate_bp: number;
    net_bani: string;
    vat_bani: string;
    total_bani: string;
    quarterly: boolean;
  }>(sql`
    SELECT v.id AS version_id, s.number, l.kind, l.vat_rule_id, l.vat_treatment, l.vat_rate_bp,
           sum(l.net_bani)::text AS net_bani, sum(l.vat_bani)::text AS vat_bani,
           sum(l.total_bani)::text AS total_bani, ${coversQuarter("v")} AS quarterly
      FROM billing.statement s
      JOIN billing.statement_version v ON v.statement_id = s.id AND v.status IN ${LIVE}
      JOIN billing.statement_line l ON l.statement_version_id = v.id
     WHERE s.client_id = ${clientId} AND s.period_month = ${month}::date AND s.source = 'period'
     GROUP BY v.id, s.number, l.kind, l.vat_rule_id, l.vat_treatment, l.vat_rate_bp
     ORDER BY s.number, l.kind, l.vat_rate_bp`);
  return rows.map((r) => ({
    versionId: r.version_id,
    number: r.number,
    kind: r.kind,
    vatRuleId: r.vat_rule_id,
    vatTreatment: r.vat_treatment,
    vatRateBp: Number(r.vat_rate_bp),
    netBani: BigInt(r.net_bani),
    vatBani: BigInt(r.vat_bani),
    totalBani: BigInt(r.total_bani),
    quarterly: r.quarterly,
  }));
}

/** The client's invoices for the month, newest version first, locked. */
export async function selectClientInvoices(tx: Tx, clientId: string, month: string) {
  const { rows } = await tx.execute<{
    id: string;
    version_no: number;
    status: string;
    versions: string[] | null;
  }>(sql`
    SELECT i.id, i.version_no, i.status,
           (SELECT array_agg(statement_version_id ORDER BY statement_version_id)
              FROM billing.invoice_statement x WHERE x.invoice_id = i.id) AS versions
      FROM billing.invoice i
     WHERE i.client_id = ${clientId} AND i.period_month = ${month}::date AND i.source = 'period'
     ORDER BY i.version_no DESC
       FOR NO KEY UPDATE`);
  return rows.map((r) => ({
    id: r.id,
    versionNo: Number(r.version_no),
    status: r.status,
    versions: r.versions ?? [],
  }));
}

export async function insertInvoice(tx: Tx, row: typeof invoice.$inferInsert) {
  await tx.insert(invoice).values(row);
}

export async function updateInvoiceTotals(
  tx: Tx,
  id: string,
  t: { netBani: bigint; vatBani: bigint; totalBani: bigint; by: string; at: Date },
) {
  await tx
    .update(invoice)
    .set({
      netBani: t.netBani,
      vatBani: t.vatBani,
      totalBani: t.totalBani,
      updatedBy: t.by,
      updatedAt: t.at,
    })
    .where(eq(invoice.id, id));
}

/** Empties a draft invoice before it is rebuilt (the triggers refuse other invoices). */
export async function clearDraftInvoice(tx: Tx, id: string) {
  await tx.delete(invoiceLine).where(eq(invoiceLine.invoiceId, id));
  await tx.delete(invoiceStatement).where(eq(invoiceStatement.invoiceId, id));
}

export async function insertInvoiceContent(
  tx: Tx,
  links: (typeof invoiceStatement.$inferInsert)[],
  lines: (typeof invoiceLine.$inferInsert)[],
) {
  if (links.length > 0) await tx.insert(invoiceStatement).values(links);
  if (lines.length > 0) await tx.insert(invoiceLine).values(lines);
}

export type CompanyProfileRow = typeof companyProfile.$inferSelect;

export async function selectCompanyProfile(db: DbExecutor): Promise<CompanyProfileRow | undefined> {
  const [row] = await db.select().from(companyProfile).where(eq(companyProfile.id, 1));
  return row;
}

export async function upsertCompanyProfile(
  tx: Tx,
  row: Omit<typeof companyProfile.$inferInsert, "id">,
) {
  await tx
    .insert(companyProfile)
    .values({ ...row, id: 1 })
    .onConflictDoUpdate({ target: companyProfile.id, set: row });
}

/** For the PDF job: a version with its statement, lines and snapshot. */
export async function selectVersionForPdf(db: DbExecutor, versionId: string) {
  const { rows } = await db.execute<{
    id: string;
    status: string;
    version_no: number;
    pdf_file_id: string | null;
    snapshot: Record<string, unknown>;
    issue_date: string | null;
    net_bani: string;
    vat_bani: string;
    total_bani: string;
    number: string | null;
    period_month: string;
    source: string;
  }>(sql`
    SELECT v.id, v.status, v.version_no, v.pdf_file_id, v.snapshot, v.issue_date::text AS issue_date,
           v.net_bani::text AS net_bani, v.vat_bani::text AS vat_bani, v.total_bani::text AS total_bani,
           s.number, to_char(s.period_month, 'YYYY-MM') AS period_month, s.source
      FROM billing.statement_version v JOIN billing.statement s ON s.id = v.statement_id
     WHERE v.id = ${versionId}`);
  const r = rows[0];
  if (!r) return undefined;
  return {
    id: r.id,
    status: r.status,
    versionNo: Number(r.version_no),
    pdfFileId: r.pdf_file_id,
    snapshot: r.snapshot,
    issueDate: r.issue_date,
    netBani: BigInt(r.net_bani),
    vatBani: BigInt(r.vat_bani),
    totalBani: BigInt(r.total_bani),
    number: r.number,
    month: r.period_month,
    source: r.source,
  };
}

/**
 * The month's statements whose live version has a PDF, by number, for the
 * ZIP download: the file, the number and version, and the client's name as
 * printed on the act (from the version's document snapshot).
 */
export async function selectMonthPdfs(db: DbExecutor, month: string) {
  const { rows } = await db.execute<{
    pdf_file_id: string;
    number: string;
    version_no: number;
    client_name: string | null;
  }>(sql`
    SELECT v.pdf_file_id, s.number, v.version_no,
           v.snapshot #>> '{document,client,legalName}' AS client_name
      FROM billing.statement s
      JOIN billing.statement_version v ON v.id = s.live_version_id
     WHERE s.period_month = ${month}::date AND v.pdf_file_id IS NOT NULL AND s.number IS NOT NULL
     ORDER BY s.number COLLATE "C"`);
  return rows.map((r) => ({
    fileId: r.pdf_file_id,
    number: r.number,
    versionNo: Number(r.version_no),
    clientName: r.client_name,
  }));
}

/** Attaches the rendered PDF once; false when another run attached one first. */
export async function attachPdf(db: DbExecutor, versionId: string, fileId: string) {
  const { rows } = await db.execute<{ id: string }>(sql`
    UPDATE billing.statement_version SET pdf_file_id = ${fileId}
     WHERE id = ${versionId} AND pdf_file_id IS NULL RETURNING id`);
  return rows.length === 1;
}

/** An issued milestone statement's number, live version and latest invoice (M8). */
export async function selectIssuedMilestone(tx: Tx, statementId: string) {
  const { rows } = await tx.execute<{
    number: string;
    live_version_id: string;
    invoice_id: string | null;
  }>(sql`
    SELECT s.number, s.live_version_id,
           (SELECT i.id FROM billing.invoice i WHERE i.milestone_id = s.milestone_id
             ORDER BY i.version_no DESC LIMIT 1) AS invoice_id
      FROM billing.statement s WHERE s.id = ${statementId}::uuid`);
  const r = rows[0]!;
  return { number: r.number, versionId: r.live_version_id, invoiceId: r.invoice_id };
}
