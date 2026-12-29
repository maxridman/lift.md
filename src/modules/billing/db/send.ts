import { sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { coversQuarter, inList } from "./statements";

/** A live invoice with what its document email needs (M8 phase 4). */
export interface SendableInvoice {
  invoiceId: string;
  clientId: string;
  periodMonth: string;
  source: "period" | "milestone";
  status: string;
  totalBani: bigint;
  /** e-Factura series and number once registered there. */
  efactura: string | null;
  statements: {
    statementId: string;
    number: string;
    totalBani: bigint;
    dueDate: string | null;
    pdfFileId: string | null;
    milestoneLabel: string | null;
    /** Covers the quarter that ends with the invoice's month (ADR-113). */
    quarterly: boolean;
  }[];
}

/**
 * The live invoices of a month (or the one covering a statement), newest
 * version only, with the live statement versions they cover in number order.
 */
export async function selectSendableInvoices(
  db: DbExecutor,
  f: { month?: string; clientIds?: readonly string[]; statementId?: string; anyStatus?: boolean },
): Promise<SendableInvoice[]> {
  // The log also lists emails of invoices that were superseded since.
  const where = [
    f.anyStatus
      ? sql`i.status <> 'draft'`
      : sql`i.status IN ('approved','uploaded','exported','signed','delivered')`,
  ];
  if (f.month) where.push(sql`i.period_month = ${f.month}::date`);
  if (f.clientIds?.length) where.push(sql`i.client_id IN (${inList(f.clientIds)})`);
  if (f.statementId) {
    where.push(sql`EXISTS (SELECT 1 FROM billing.invoice_statement x
      JOIN billing.statement_version v2 ON v2.id = x.statement_version_id
      WHERE x.invoice_id = i.id AND v2.statement_id = ${f.statementId}::uuid
        ${f.anyStatus ? sql`` : sql`AND v2.id = (SELECT live_version_id FROM billing.statement WHERE id = v2.statement_id)`})`);
  }
  const { rows } = await db.execute<{
    invoice_id: string;
    client_id: string;
    period_month: string;
    source: "period" | "milestone";
    status: string;
    total_bani: string;
    efactura: string | null;
    statements: {
      statementId: string;
      number: string;
      totalBani: string;
      dueDate: string | null;
      pdfFileId: string | null;
      milestoneLabel: string | null;
      quarterly: boolean;
    }[];
  }>(sql`
    SELECT i.id AS invoice_id, i.client_id, to_char(i.period_month, 'YYYY-MM') AS period_month,
           i.source, i.status, i.total_bani::text,
           (SELECT e.seria || ' ' || e.number FROM billing.efactura_submission e
             WHERE e.invoice_id = i.id AND e.seria IS NOT NULL) AS efactura,
           COALESCE((
             SELECT json_agg(json_build_object(
                      'statementId', s.id, 'number', s.number, 'totalBani', v.total_bani::text,
                      'dueDate', s.due_date, 'pdfFileId', v.pdf_file_id,
                      'milestoneLabel', v.snapshot #>> '{milestone,label}',
                      'quarterly', ${coversQuarter("v")})
                    ORDER BY s.number)
               FROM billing.invoice_statement x
               JOIN billing.statement_version v ON v.id = x.statement_version_id
               JOIN billing.statement s ON s.live_version_id = v.id
              WHERE x.invoice_id = i.id), '[]'::json) AS statements
      FROM billing.invoice i
     WHERE ${sql.join(where, sql` AND `)}
     ORDER BY i.client_id, i.period_month, i.source, i.version_no`);
  return rows.map((r) => ({
    invoiceId: r.invoice_id,
    clientId: r.client_id,
    periodMonth: r.period_month,
    source: r.source,
    status: r.status,
    totalBani: BigInt(r.total_bani),
    efactura: r.efactura,
    statements: r.statements.map((s) => ({ ...s, totalBani: BigInt(s.totalBani) })),
  }));
}
