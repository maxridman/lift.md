import { and, eq, inArray, sql } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import { efacturaSubmission, type EFacturaState, invoice } from "./schema";

/**
 * Data access for invoices on their way to e-Factura (M2 phase 10,
 * ADR-054). Status moves are guarded by the expected current status, so a
 * superseded invoice or a version that moved on is never touched; the
 * triggers in 0023 still check every transition. Writers hold the period
 * key (exclusive for issuing, shared for the worker), then versions, then
 * invoices.
 */

export interface MonthInvoiceRow {
  id: string;
  clientId: string;
  clientName: string | null;
  buyerIdno: string | null;
  versionNo: number;
  status: string;
  netBani: bigint;
  vatBani: bigint;
  totalBani: bigint;
  lines: number;
  submission: {
    state: EFacturaState;
    seria: string | null;
    number: string | null;
    lastError: string | null;
    gateway: string;
    /** A post went out without a definite answer: a draft may exist in e-Factura. */
    postedUnconfirmed: boolean;
  } | null;
}

/** The month's invoices that are not superseded, with their client and upload state. */
export async function selectMonthInvoices(
  db: DbExecutor,
  month: string,
  ids?: readonly string[],
  lock = false,
): Promise<MonthInvoiceRow[]> {
  const { rows } = await db.execute<{
    id: string;
    client_id: string;
    client_name: string | null;
    buyer_idno: string | null;
    version_no: number;
    status: string;
    net_bani: string;
    vat_bani: string;
    total_bani: string;
    lines: number;
    state: EFacturaState | null;
    seria: string | null;
    number: string | null;
    last_error: string | null;
    gateway: string | null;
    posted_unconfirmed: boolean | null;
  }>(sql`
    SELECT i.id, i.client_id, i.version_no, i.status,
           i.net_bani::text, i.vat_bani::text, i.total_bani::text,
           (SELECT count(*)::int FROM billing.invoice_line l WHERE l.invoice_id = i.id) AS lines,
           d.doc->'client'->>'legalName' AS client_name, d.doc->'client'->>'idno' AS buyer_idno,
           e.state, e.seria, e.number, e.last_error, e.gateway, e.posted_unconfirmed
      FROM billing.invoice i
      LEFT JOIN LATERAL (
        SELECT v.snapshot->'document' AS doc
          FROM billing.invoice_statement x
          JOIN billing.statement_version v ON v.id = x.statement_version_id
         WHERE x.invoice_id = i.id
         ORDER BY v.id LIMIT 1) d ON true
      LEFT JOIN billing.efactura_submission e ON e.invoice_id = i.id
     WHERE i.period_month = ${month}::date AND i.status NOT IN ('superseded','cancelled')
       ${
         ids
           ? sql`AND i.id IN (${sql.join(
               ids.map((id) => sql`${id}::uuid`),
               sql`, `,
             )})`
           : sql``
       }
     ORDER BY ${lock ? sql`i.id` : sql`client_name NULLS LAST, i.id`}
     ${lock ? sql`FOR NO KEY UPDATE OF i` : sql``}`);
  // Locking runs in id order (one order for every caller); the screen sorts by client.
  return rows.map((r) => ({
    id: r.id,
    clientId: r.client_id,
    clientName: r.client_name,
    buyerIdno: r.buyer_idno,
    versionNo: Number(r.version_no),
    status: r.status,
    netBani: BigInt(r.net_bani),
    vatBani: BigInt(r.vat_bani),
    totalBani: BigInt(r.total_bani),
    lines: Number(r.lines),
    submission: r.state
      ? {
          state: r.state,
          seria: r.seria,
          number: r.number,
          lastError: r.last_error,
          gateway: r.gateway ?? "soap",
          postedUnconfirmed: r.posted_unconfirmed ?? false,
        }
      : null,
  }));
}

/** The invoice a draft replaces, locked, with its upload state (none when it was never sent). */
export async function selectSupersededTarget(tx: Tx, invoiceId: string) {
  const { rows } = await tx.execute<{
    id: string;
    status: string;
    state: EFacturaState | null;
    seria: string | null;
    number: string | null;
  }>(sql`
    SELECT p.id, p.status, e.state, e.seria, e.number
      FROM billing.invoice d
      JOIN billing.invoice p ON p.id = d.supersedes_id
      LEFT JOIN billing.efactura_submission e ON e.invoice_id = p.id
     WHERE d.id = ${invoiceId}
       FOR NO KEY UPDATE OF p`);
  return rows[0] ?? null;
}

/** Moves an invoice when it is still in `from`; false when it moved on. */
export async function setInvoiceStatus(
  tx: Tx,
  id: string,
  from: readonly string[],
  to: string,
  by: string,
  at: Date,
): Promise<boolean> {
  const rows = await tx
    .update(invoice)
    .set({ status: to, updatedBy: by, updatedAt: at })
    .where(and(eq(invoice.id, id), inArray(invoice.status, [...from])))
    .returning({ id: invoice.id });
  return rows.length === 1;
}

export async function setInvoiceReference(tx: Tx, id: string, reference: string) {
  await tx.update(invoice).set({ supplierReference: reference }).where(eq(invoice.id, id));
}

/** Moves the invoice's statement versions that are in `from` (others are left as they are). */
export async function moveInvoiceVersions(
  tx: Tx,
  invoiceId: string,
  from: string,
  to: string,
  by: string,
  at: Date,
): Promise<number> {
  // Rows are locked in id order first, so two writers never wait on each other in a cycle.
  const { rows } = await tx.execute<{ id: string }>(sql`
    UPDATE billing.statement_version v
       SET status = ${to}, updated_by = ${by}, updated_at = ${at}
     WHERE v.id IN (
       SELECT w.id FROM billing.statement_version w
         JOIN billing.invoice_statement x ON x.statement_version_id = w.id
        WHERE x.invoice_id = ${invoiceId} AND w.status = ${from}
        ORDER BY w.id
          FOR NO KEY UPDATE OF w)
       AND v.status = ${from}
    RETURNING v.id`);
  return rows.length;
}

export async function insertSubmission(
  tx: Tx,
  row: { id: string; invoiceId: string; gateway: "soap" | "fake"; by: string; at: Date },
) {
  await tx.insert(efacturaSubmission).values({
    id: row.id,
    invoiceId: row.invoiceId,
    gateway: row.gateway,
    requestedBy: row.by,
    nextAttemptAt: row.at,
    createdAt: row.at,
    updatedAt: row.at,
  });
}

/**
 * A failed upload goes back to the queue with fresh attempts. `last_post_at`
 * stays, so if anything was ever posted the next try searches first.
 */
export async function requeueSubmission(tx: Tx, invoiceId: string, at: Date): Promise<boolean> {
  const rows = await tx
    .update(efacturaSubmission)
    .set({
      state: "queued",
      attempts: 0,
      lastError: null,
      nextAttemptAt: at,
      updatedAt: at,
      // A definite refusal left nothing in e-Factura: no wait before the next post.
      lastPostAt: sql`CASE WHEN ${efacturaSubmission.postedUnconfirmed} THEN ${efacturaSubmission.lastPostAt} END`,
    })
    .where(and(eq(efacturaSubmission.invoiceId, invoiceId), eq(efacturaSubmission.state, "failed")))
    .returning({ id: efacturaSubmission.id });
  return rows.length === 1;
}

export interface ClaimedSubmission {
  id: string;
  invoiceId: string;
  attempts: number;
  requestedBy: string;
  month: string;
  /** The claim's own time: every later write is fenced on it. */
  claimedAt: Date;
  lastPostAt: Date | null;
}

/**
 * Claims due uploads of this gateway (SKIP LOCKED, so two workers never
 * share one): queued or unknown rows whose time has come, and in-flight
 * rows abandoned for `staleMs` (a worker died mid-call). Only invoices still
 * approved; the invoice is share-locked so issuing can't replace it meanwhile.
 */
export async function claimDueSubmissions(
  db: DbExecutor,
  a: { now: Date; limit: number; staleMs: number; gateway: "soap" | "fake" },
): Promise<ClaimedSubmission[]> {
  const stale = new Date(a.now.getTime() - a.staleMs);
  const { rows } = await db.execute<{
    id: string;
    invoice_id: string;
    attempts: number;
    requested_by: string;
    month: string;
    last_post_at: Date | string | null;
  }>(sql`
    UPDATE billing.efactura_submission e
       SET state = 'in_flight', claimed_at = ${a.now}, attempts = e.attempts + 1,
           updated_at = ${a.now}
      FROM billing.invoice i
     WHERE i.id = e.invoice_id AND i.status = 'approved'
       AND e.id IN (
         SELECT s.id FROM billing.efactura_submission s
           JOIN billing.invoice j ON j.id = s.invoice_id AND j.status = 'approved'
          WHERE s.gateway = ${a.gateway}
            AND ((s.state IN ('queued','unknown') AND s.next_attempt_at <= ${a.now})
             OR (s.state = 'in_flight' AND s.claimed_at < ${stale}))
          ORDER BY s.next_attempt_at, s.id
          LIMIT ${a.limit}
            FOR NO KEY UPDATE OF s SKIP LOCKED
            FOR SHARE OF j)
    RETURNING e.id, e.invoice_id, e.attempts, e.requested_by, e.last_post_at,
              to_char(i.period_month, 'YYYY-MM') AS month`);
  // RETURNING has no order: sort, so batches and their XML are predictable.
  return rows
    .map((r) => ({
      id: r.id,
      invoiceId: r.invoice_id,
      attempts: Number(r.attempts),
      requestedBy: r.requested_by,
      month: r.month,
      claimedAt: a.now,
      lastPostAt: r.last_post_at ? new Date(r.last_post_at) : null,
    }))
    .sort((x, y) => x.invoiceId.localeCompare(y.invoiceId));
}

export interface XmlSource {
  id: string;
  issueDate: string | null;
  document: {
    supplier?: {
      legalName?: string;
      idno?: string;
      legalAddress?: string;
      iban?: string | null;
      bankName?: string | null;
    };
    client?: { legalName?: string; idno?: string | null; legalAddress?: string };
  } | null;
  lines: {
    lineNo: number;
    kind: string;
    description: string;
    quantity: string;
    unit: string;
    unitPriceBani: bigint;
    netBani: bigint;
    vatTreatment: string;
    vatRateBp: number;
    vatCode: string | null;
    vatBani: bigint;
    totalBani: bigint;
  }[];
}

/** What the e-Factura XML of each invoice needs: lines, VAT codes and the frozen parties. */
export async function selectXmlSources(
  db: DbExecutor,
  ids: readonly string[],
): Promise<XmlSource[]> {
  if (ids.length === 0) return [];
  const list = sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  const { rows: heads } = await db.execute<{
    id: string;
    issue_date: string | null;
    doc: XmlSource["document"];
  }>(sql`
    SELECT i.id, d.issue_date::text AS issue_date, d.doc
      FROM billing.invoice i
      LEFT JOIN LATERAL (
        SELECT v.snapshot->'document' AS doc, v.issue_date
          FROM billing.invoice_statement x
          JOIN billing.statement_version v ON v.id = x.statement_version_id
         WHERE x.invoice_id = i.id
         ORDER BY v.issue_date DESC NULLS LAST, v.id LIMIT 1) d ON true
     WHERE i.id IN (${list})
     ORDER BY i.id`);
  const { rows: lines } = await db.execute<{
    invoice_id: string;
    line_no: number;
    kind: string;
    description: string;
    quantity: string;
    unit: string;
    unit_price_bani: string;
    net_bani: string;
    vat_treatment: string;
    vat_rate_bp: number;
    vat_code: string | null;
    vat_bani: string;
    total_bani: string;
  }>(sql`
    SELECT l.invoice_id, l.line_no, l.kind, l.description, l.quantity::text, l.unit,
           l.unit_price_bani::text, l.net_bani::text, l.vat_treatment, l.vat_rate_bp,
           r.efactura_vat_code AS vat_code, l.vat_bani::text, l.total_bani::text
      FROM billing.invoice_line l
      JOIN billing.vat_rule r ON r.id = l.vat_rule_id
     WHERE l.invoice_id IN (${list})
     ORDER BY l.invoice_id, l.line_no`);
  return heads.map((h) => ({
    id: h.id,
    issueDate: h.issue_date,
    document: h.doc,
    lines: lines
      .filter((l) => l.invoice_id === h.id)
      .map((l) => ({
        lineNo: Number(l.line_no),
        kind: l.kind,
        description: l.description,
        quantity: l.quantity,
        unit: l.unit,
        unitPriceBani: BigInt(l.unit_price_bani),
        netBani: BigInt(l.net_bani),
        vatTreatment: l.vat_treatment,
        vatRateBp: Number(l.vat_rate_bp),
        vatCode: l.vat_code,
        vatBani: BigInt(l.vat_bani),
        totalBani: BigInt(l.total_bani),
      })),
  }));
}

/**
 * Writes the outcome of an attempt; false when the row moved on (another
 * worker took over a stale claim). In-flight rows are fenced on the claim time.
 */
export async function settleSubmission(
  tx: Tx,
  id: string,
  set: {
    state: EFacturaState;
    at: Date;
    nextAttemptAt?: Date;
    seria?: string;
    number?: string;
    efacturaStatus?: number;
    lastError?: string | null;
    lastPostAt?: Date;
    postedUnconfirmed?: boolean;
  },
  from: { state: EFacturaState; claimedAt?: Date },
): Promise<boolean> {
  const rows = await tx
    .update(efacturaSubmission)
    .set({
      state: set.state,
      updatedAt: set.at,
      ...(set.nextAttemptAt ? { nextAttemptAt: set.nextAttemptAt } : {}),
      ...(set.seria && set.number ? { seria: set.seria, number: set.number } : {}),
      ...(set.efacturaStatus !== undefined ? { efacturaStatus: set.efacturaStatus } : {}),
      ...(set.lastError !== undefined ? { lastError: set.lastError } : {}),
      ...(set.lastPostAt ? { lastPostAt: set.lastPostAt } : {}),
      ...(set.postedUnconfirmed !== undefined ? { postedUnconfirmed: set.postedUnconfirmed } : {}),
    })
    .where(
      and(
        eq(efacturaSubmission.id, id),
        eq(efacturaSubmission.state, from.state),
        ...(from.claimedAt ? [eq(efacturaSubmission.claimedAt, from.claimedAt)] : []),
      ),
    )
    .returning({ id: efacturaSubmission.id });
  return rows.length === 1;
}

/** Drafts in e-Factura whose status check is due. */
export async function selectDueChecks(db: DbExecutor, now: Date, limit: number) {
  const { rows } = await db.execute<{
    id: string;
    invoice_id: string;
    seria: string;
    number: string;
    requested_by: string;
    month: string;
  }>(sql`
    SELECT e.id, e.invoice_id, e.seria, e.number, e.requested_by,
           to_char(i.period_month, 'YYYY-MM') AS month
      FROM billing.efactura_submission e
      JOIN billing.invoice i ON i.id = e.invoice_id
     WHERE e.state = 'draft_created' AND e.next_attempt_at <= ${now}
     ORDER BY e.next_attempt_at
     LIMIT ${limit}`);
  return rows.map((r) => ({
    id: r.id,
    invoiceId: r.invoice_id,
    seria: r.seria,
    number: r.number,
    requestedBy: r.requested_by,
    month: r.month,
  }));
}

/** Pushes the next status check of these drafts (e-Factura did not answer). */
export async function postponeChecks(db: DbExecutor, ids: readonly string[], next: Date) {
  if (ids.length === 0) return;
  await db
    .update(efacturaSubmission)
    .set({ nextAttemptAt: next })
    .where(
      and(inArray(efacturaSubmission.id, [...ids]), eq(efacturaSubmission.state, "draft_created")),
    );
}
