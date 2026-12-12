import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { readCredentialMeta } from "@/platform/credentials";
import { Conflict, PeriodLocked } from "@/platform/problem";

import {
  insertSubmission,
  type MonthInvoiceRow,
  moveInvoiceVersions,
  requeueSubmission,
  selectMonthInvoices,
  selectSupersededTarget,
  selectXmlSources,
  setInvoiceStatus,
} from "../db/efactura";
import { lockPeriodsExclusive, lockPeriodsShared, selectPeriodStatus } from "../db/statements";
import { canExport, canSend } from "../efactura/outgoing";
import { mappingProblems, toEFacturaInvoice } from "../efactura/map";
import { buildInvoicesXml } from "../efactura/xml";
import {
  billingMonthSchema,
  issueInvoicesSchema,
  markInvoicesExportedSchema,
  sendToEFacturaSchema,
} from "../schemas";
import { actingUser } from "./generate";

/**
 * The month's invoices on their way out (M2 phase 10, ADR-054). Issuing
 * freezes the drafts; then each approved invoice either goes to e-Factura
 * through the worker or is exported as XML and marked exported by hand.
 * Statement versions follow their invoice (approved -> uploaded | exported),
 * which is what lets the month close (ADR-053).
 */
const READ = "billing.read" as const;
const APPROVE = "billing.statement.approve" as const;
const UPLOAD = "billing.efactura.upload" as const;
const EXPORT = "billing.export" as const;

export const EFACTURA_PROVIDER = "efactura";
export const EFACTURA_UPLOAD_REQUESTED = "billing.efactura.upload_requested.v1";
export const EFACTURA_POST_SUBSCRIBER = "billing.efactura.post";

/** Submission states during which the invoice may not be replaced or exported. */
const BUSY = new Set(["queued", "in_flight", "unknown"]);
/** States after which a draft exists in e-Factura. */
const IN_EFACTURA = new Set(["draft_created", "signed", "rejected"]);

export type InvoiceView = MonthInvoiceRow & { problems: string[] };

export interface MonthInvoices {
  month: string;
  invoices: InvoiceView[];
  sending: { mode: "soap" | "fake"; configured: boolean };
}

async function sendingState(db: DbExecutor, mode: "soap" | "fake") {
  return {
    mode,
    configured: mode === "fake" || (await readCredentialMeta(db, EFACTURA_PROVIDER)) !== null,
  };
}

async function withProblems(db: DbExecutor, rows: MonthInvoiceRow[]): Promise<InvoiceView[]> {
  const check = rows.filter((r) => r.status === "approved" || r.status === "draft");
  const sources = await selectXmlSources(
    db,
    check.map((r) => r.id),
  );
  const problems = new Map(sources.map((s) => [s.id, mappingProblems(toEFacturaInvoice(s))]));
  return rows.map((r) => ({ ...r, problems: r.lines === 0 ? [] : (problems.get(r.id) ?? []) }));
}

/** The month's invoices with their upload state and anything that blocks sending them. */
export async function listMonthInvoices(
  db: DbExecutor,
  ctx: ActorContext,
  input: { month: string },
  deps: { mode: "soap" | "fake" },
): Promise<MonthInvoices> {
  authorize(ctx, READ);
  const month = billingMonthSchema.parse(input.month);
  const rows = await selectMonthInvoices(db, `${month}-01`);
  return {
    month,
    invoices: await withProblems(db, rows),
    sending: await sendingState(db, deps.mode),
  };
}

export interface IssueResult {
  issued: number;
  /** Invoices with no amount (a month at 0 lei): nothing to upload, closed as exported. */
  nothingToSend: number;
  /** e-Factura drafts of replaced invoices, to cancel by hand in e-Factura (OQ-04). */
  toCancel: { seria: string; number: string }[];
}

/**
 * Issues the month's draft invoices: each replaces the client's previous
 * invoice (superseded) and becomes approved. Refused while the previous one
 * is still being uploaded. An invoice without lines is marked exported at
 * once with its statements, since there is nothing to send.
 */
export async function issueInvoices(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof issueInvoicesSchema>,
  deps: { now?: () => Date } = {},
): Promise<IssueResult> {
  authorize(ctx, APPROVE);
  const { month } = issueInvoicesSchema.parse(input);
  const by = actingUser(ctx, APPROVE);
  const now = (deps.now ?? (() => new Date()))();
  const start = `${month}-01`;
  return db.transaction(async (tx) => {
    await lockPeriodsExclusive(tx);
    if ((await selectPeriodStatus(tx, start)) === "closed") throw new PeriodLocked();
    const drafts = (await selectMonthInvoices(tx, start, undefined, true)).filter(
      (r) => r.status === "draft",
    );
    const result: IssueResult = { issued: 0, nothingToSend: 0, toCancel: [] };
    for (const draft of drafts) {
      const previous = await selectSupersededTarget(tx, draft.id);
      if (previous?.state && BUSY.has(previous.state)) {
        throw new Conflict("efactura_upload_pending");
      }
      if (previous && previous.status !== "superseded") {
        await setInvoiceStatus(tx, previous.id, [previous.status], "superseded", by, now);
        if (
          previous.state &&
          IN_EFACTURA.has(previous.state) &&
          previous.seria &&
          previous.number
        ) {
          result.toCancel.push({ seria: previous.seria, number: previous.number });
        }
      }
      await setInvoiceStatus(tx, draft.id, ["draft"], "approved", by, now);
      if (draft.lines === 0) {
        await moveInvoiceVersions(tx, draft.id, "approved", "exported", by, now);
        await setInvoiceStatus(tx, draft.id, ["approved"], "exported", by, now);
        result.nothingToSend += 1;
      }
      result.issued += 1;
      await recordAudit(tx, ctx, {
        action: "billing.invoice.issue",
        entityType: "invoice",
        entityId: draft.id,
        before: previous ? { supersedes: previous.id, status: previous.status } : null,
        after: {
          status: draft.lines === 0 ? "exported" : "approved",
          totalBani: String(draft.totalBani),
          ...(previous?.seria ? { cancelInEFactura: `${previous.seria} ${previous.number}` } : {}),
        },
      });
    }
    return result;
  });
}

export interface SendResult {
  queued: number;
  refused: { invoiceId: string; problems: string[] }[];
}

/**
 * Queues approved invoices for upload (a failed one is queued again). The
 * worker posts them in batches; nothing leaves the app inside this request.
 */
export async function requestEFacturaUpload(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof sendToEFacturaSchema>,
  deps: { mode: "soap" | "fake"; now?: () => Date },
): Promise<SendResult> {
  authorize(ctx, UPLOAD);
  const data = sendToEFacturaSchema.parse(input);
  const by = actingUser(ctx, UPLOAD);
  const now = (deps.now ?? (() => new Date()))();
  const start = `${data.month}-01`;
  return db.transaction(async (tx) => {
    if (!(await sendingState(tx, deps.mode)).configured)
      throw new Conflict("efactura_not_configured");
    const rows = await selectMonthInvoices(tx, start, data.invoiceIds, true);
    if (data.invoiceIds && rows.length !== new Set(data.invoiceIds).size) {
      throw new Conflict("invoice_not_found");
    }
    const candidates = rows.filter(canSend);
    if (data.invoiceIds && candidates.length !== rows.length) throw new Conflict("not_sendable");
    const views = await withProblems(tx, candidates);
    const result: SendResult = { queued: 0, refused: [] };
    for (const view of views) {
      if (view.problems.length > 0) {
        result.refused.push({ invoiceId: view.id, problems: view.problems });
        continue;
      }
      if (view.submission) {
        await requeueSubmission(tx, view.id, now);
      } else {
        await insertSubmission(tx, {
          id: newId(now),
          invoiceId: view.id,
          gateway: deps.mode,
          by,
          at: now,
        });
      }
      result.queued += 1;
    }
    if (result.queued > 0) {
      await recordAudit(tx, ctx, {
        action: "billing.efactura.request",
        entityType: "billing_period",
        entityId: start,
        before: null,
        after: {
          queued: result.queued,
          refused: result.refused.length,
          gateway: deps.mode,
        },
      });
      await emit(tx, ctx, {
        type: EFACTURA_UPLOAD_REQUESTED,
        aggregateType: "billing_period",
        aggregateId: start,
        payload: { month: data.month },
      });
    }
    return result;
  });
}

/**
 * The month's approved invoices that are not going through the API, as one
 * e-Factura XML file for the manual import. Invoices that can't be written
 * are listed, not silently left out; one whose upload ended without an
 * answer stays out (a draft may exist) until a send finds or refuses it.
 */
export async function exportInvoicesXml(
  db: DbExecutor,
  ctx: ActorContext,
  input: { month: string },
): Promise<{ xml: string | null; invoiceIds: string[]; skipped: InvoiceView[] }> {
  authorize(ctx, EXPORT);
  const month = billingMonthSchema.parse(input.month);
  const rows = (await selectMonthInvoices(db, `${month}-01`)).filter(canExport);
  const views = await withProblems(db, rows);
  const ok = views.filter((v) => v.problems.length === 0);
  const sources = await selectXmlSources(
    db,
    ok.map((v) => v.id),
  );
  const invoices = sources.map(toEFacturaInvoice);
  return {
    xml: invoices.length > 0 ? buildInvoicesXml(invoices) : null,
    invoiceIds: ok.map((v) => v.id),
    skipped: views.filter((v) => v.problems.length > 0),
  };
}

/**
 * The accountant uploaded these invoices by hand: they and their approved
 * statement versions become exported, so the month can close.
 */
export async function markInvoicesExported(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof markInvoicesExportedSchema>,
  deps: { now?: () => Date } = {},
): Promise<{ exported: number }> {
  // Filing the documents is the uploader's step, not a read: billing.export only downloads.
  authorize(ctx, UPLOAD);
  const data = markInvoicesExportedSchema.parse(input);
  const by = actingUser(ctx, UPLOAD);
  const now = (deps.now ?? (() => new Date()))();
  const start = `${data.month}-01`;
  return db.transaction(async (tx) => {
    await lockPeriodsExclusive(tx);
    if ((await selectPeriodStatus(tx, start)) === "closed") throw new PeriodLocked();
    const rows = await selectMonthInvoices(tx, start, data.invoiceIds, true);
    if (rows.length !== new Set(data.invoiceIds).size || !rows.every(canExport)) {
      throw new Conflict("not_exportable");
    }
    for (const row of rows) {
      await moveInvoiceVersions(tx, row.id, "approved", "exported", by, now);
      await setInvoiceStatus(tx, row.id, ["approved"], "exported", by, now);
      await recordAudit(tx, ctx, {
        action: "billing.invoice.mark_exported",
        entityType: "invoice",
        entityId: row.id,
        before: { status: "approved", submission: row.submission?.state ?? null },
        after: { status: "exported" },
      });
    }
    return { exported: rows.length };
  });
}
