import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import {
  type DocumentDelivery,
  listDocumentDeliveries,
  MAX_DOCUMENTS,
  requestDocumentEmail,
} from "@/modules/notifications";
import { type DocumentRecipients, getDocumentRecipients } from "@/modules/register";
import { type ActorContext, authorize, can } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { Conflict } from "@/platform/problem";

import { selectCompanyProfile } from "../db/approval";
import { selectSendableInvoices, type SendableInvoice } from "../db/send";
import { quarterMonths } from "../periods";
import {
  documentEmailsSchema,
  sendDocumentsSchema,
  sendStatementDocumentsSchema,
} from "../schemas";

/**
 * Statements to clients by email (M8 phase 4, ADR-061): one email per live
 * invoice (a client's month, or one milestone) to each of the client's
 * document recipients, in the client's language, with the statement PDFs
 * attached and the e-Factura reference in the text. Queued in the request,
 * sent by the worker; each send and resend is a delivery row (the log).
 */
const SEND = "billing.email.send" as const;
const READ = "billing.read" as const;

export type SkipReason =
  "invoice_not_sent" | "pdf_pending" | "no_address" | "already_sent" | "too_many_acts";

/** One request queues at most this many emails (a month is about 250 clients). */
const MAX_EMAILS = 1000;

export interface DocumentSendRow {
  invoiceId: string;
  clientId: string;
  client: string;
  source: "period" | "milestone";
  reference: string;
  totalBani: bigint;
  recipients: string[];
  /** Null when it can go now. */
  skip: SkipReason | null;
}

function reasonOf(inv: SendableInvoice, to: DocumentRecipients | undefined): SkipReason | null {
  // The fiscal invoice must exist outside the platform before the client hears of it.
  if (inv.status === "approved") return "invoice_not_sent";
  if (!inv.statements.length || inv.statements.some((s) => !s.pdfFileId)) return "pdf_pending";
  // One client with too many acts waits alone, instead of holding up everybody's mail.
  if (inv.statements.length > MAX_DOCUMENTS) return "too_many_acts";
  if (!to?.emails.length) return "no_address";
  return null;
}

function referenceOf(inv: SendableInvoice): string {
  return inv.source === "milestone" || inv.statements.length === 1
    ? (inv.statements[0]?.number ?? inv.periodMonth)
    : inv.periodMonth;
}

async function plan(
  db: DbExecutor,
  ctx: ActorContext,
  invoices: SendableInvoice[],
  opts: { resend: boolean } = { resend: false },
): Promise<{ rows: DocumentSendRow[]; recipients: Map<string, DocumentRecipients> }> {
  // A month's send skips invoices already emailed (queued or sent): another tab,
  // another person or a reload doesn't mail the client twice. One statement's send is a resend.
  const done = new Set(
    opts.resend || !invoices.length
      ? []
      : (
          await listDocumentDeliveries(db, ctx, {
            relatedType: "billing.invoice",
            relatedIds: invoices.map((i) => i.invoiceId),
          })
        )
          .filter((d) => d.status !== "failed")
          .map((d) => d.relatedId),
  );
  const recipients = new Map(
    (await getDocumentRecipients(db, ctx, { clientIds: invoices.map((i) => i.clientId) })).map(
      (r) => [r.clientId, r],
    ),
  );
  const rows = invoices.map((inv) => {
    const to = recipients.get(inv.clientId);
    return {
      invoiceId: inv.invoiceId,
      clientId: inv.clientId,
      client: to?.legalName ?? "—",
      source: inv.source,
      reference: referenceOf(inv),
      totalBani: inv.totalBani,
      recipients: to?.emails ?? [],
      skip: reasonOf(inv, to) ?? (done.has(inv.invoiceId) ? "already_sent" : null),
    };
  });
  return { rows, recipients };
}

/** What sending a month's documents would do: per invoice, its recipients or why it waits. */
export async function previewDocumentSend(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof sendDocumentsSchema>,
): Promise<DocumentSendRow[]> {
  authorize(ctx, SEND);
  authorize(ctx, READ);
  const data = sendDocumentsSchema.parse(input);
  const invoices = await selectSendableInvoices(db, {
    month: `${data.month}-01`,
    clientIds: data.clientIds,
  });
  return (await plan(db, ctx, invoices)).rows;
}

async function queue(
  db: Db,
  ctx: ActorContext,
  select: (tx: DbExecutor) => Promise<SendableInvoice[]>,
  audit: { entityType: string; entityId: string; after: Record<string, unknown> },
  opts: { strict: boolean },
): Promise<{ queued: number; rows: DocumentSendRow[] }> {
  const profile = await selectCompanyProfile(db);
  if (!profile) throw new Conflict("company_profile_missing");
  return db.transaction(async (tx) => {
    // Read inside the transaction, so a status or PDF can't change between check and queue.
    const invoices = await select(tx);
    if (opts.strict && !invoices.length) throw new Conflict("invoice_not_issued");
    const { rows, recipients } = await plan(tx, ctx, invoices, { resend: opts.strict });
    // One statement's send says why it can't go instead of quietly sending nothing.
    const refused = rows.find((r) => r.skip);
    if (opts.strict && refused?.skip) throw new Conflict(refused.skip);
    const emails = rows.reduce((n, r) => n + (r.skip ? 0 : r.recipients.length), 0);
    if (emails > MAX_EMAILS) throw new Conflict("too_many_emails");
    let queued = 0;
    for (const [i, inv] of invoices.entries()) {
      const row = rows[i]!;
      if (row.skip) continue;
      const to = recipients.get(inv.clientId)!;
      const milestone = inv.source === "milestone" ? inv.statements[0]?.milestoneLabel : null;
      const dueDates = inv.statements.flatMap((s) => (s.dueDate ? [s.dueDate] : [])).sort();
      for (const email of to.emails) {
        await requestDocumentEmail(tx, ctx, {
          template: "billing.documents",
          recipient: email,
          locale: to.locale,
          data: {
            company: { name: profile.legalName, email: profile.email, phone: profile.phone },
            client: to.legalName,
            period: milestone
              ? { kind: "milestone", label: milestone }
              : {
                  kind: "month",
                  month: inv.periodMonth,
                  ...(inv.statements.some((s) => s.quarterly)
                    ? { fromMonth: quarterMonths(inv.periodMonth)[0] }
                    : {}),
                },
            statements: inv.statements.map((s) => ({
              number: s.number,
              totalBani: String(s.totalBani),
            })),
            invoice: {
              reference: inv.efactura,
              totalBani: String(inv.totalBani),
              dueDate: dueDates[0] ?? null,
            },
            reference: row.reference,
          },
          fileIds: inv.statements.map((s) => s.pdfFileId!),
          related: { type: "billing.invoice", id: inv.invoiceId },
        });
        queued += 1;
      }
    }
    // Counts only: addresses and amounts stay in the delivery rows.
    await recordAudit(tx, ctx, {
      action: "billing.documents.send",
      entityType: audit.entityType,
      entityId: audit.entityId,
      after: {
        ...audit.after,
        emails: queued,
        invoices: rows.filter((r) => !r.skip).length,
        skipped: rows.filter((r) => r.skip).length,
      },
    });
    return { queued, rows };
  });
}

/**
 * Sends a month's documents (optionally only some clients'): every live
 * invoice of the month that can go. Each call sends again (a resend is
 * logged like a send); the action's idempotency key stops a double click.
 */
export async function sendDocuments(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof sendDocumentsSchema>,
): Promise<{ queued: number; skipped: DocumentSendRow[] }> {
  authorize(ctx, SEND);
  authorize(ctx, READ);
  const data = sendDocumentsSchema.parse(input);
  const month = `${data.month}-01`;
  const { queued, rows } = await queue(
    db,
    ctx,
    (tx) => selectSendableInvoices(tx, { month, clientIds: data.clientIds }),
    {
      entityType: "billing_period",
      entityId: month,
      after: { month: data.month, clients: data.clientIds?.length ?? null },
    },
    { strict: false },
  );
  return { queued, skipped: rows.filter((r) => r.skip) };
}

/** Sends (again) the documents of one statement's invoice, or says why it can't go yet. */
export async function sendStatementDocuments(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof sendStatementDocumentsSchema>,
): Promise<{ queued: number }> {
  authorize(ctx, SEND);
  authorize(ctx, READ);
  const { statementId } = sendStatementDocumentsSchema.parse(input);
  const { queued } = await queue(
    db,
    ctx,
    async (tx) => (await selectSendableInvoices(tx, { statementId })).slice(-1),
    { entityType: "statement", entityId: statementId, after: {} },
    { strict: true },
  );
  return { queued };
}

export type DocumentEmail = DocumentDelivery & { invoiceId: string };

/** The sent-mail log of a month's or one statement's invoices, newest first (billing.read). */
export async function listDocumentEmails(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof documentEmailsSchema>,
): Promise<DocumentEmail[]> {
  authorize(ctx, READ);
  const data = documentEmailsSchema.parse(input);
  const invoices =
    "statementId" in data
      ? await selectSendableInvoices(db, { statementId: data.statementId, anyStatus: true })
      : await selectSendableInvoices(db, { month: `${data.month}-01`, anyStatus: true });
  const rows = await listDocumentDeliveries(db, ctx, {
    relatedType: "billing.invoice",
    relatedIds: invoices.map((i) => i.invoiceId).slice(0, 500),
  });
  // Readers who don't send see where it went only roughly (the address is a client contact's).
  const full = can(ctx, SEND);
  return rows.map((r) => ({
    ...r,
    invoiceId: r.relatedId,
    recipient: full ? r.recipient : maskEmail(r.recipient),
  }));
}

function maskEmail(address: string): string {
  const [local = "", domain = ""] = address.split("@");
  return `${local.slice(0, 1)}***@${domain}`;
}
