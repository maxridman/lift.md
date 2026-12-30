import { z } from "zod";

import {
  type ObjectStorage,
  type PdfRenderer,
  readStoredFile,
  storeFile,
} from "@/modules/documents";
import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { brandFontCss } from "@/platform/html/fonts";
import { logger } from "@/platform/logger";

import { attachPdf, selectMonthPdfs, selectVersionForPdf } from "../db/approval";
import { selectVatRules } from "../db/billing";
import { selectLines } from "../db/statements";
import { forma2Html } from "../documents/forma2";
import type { DocumentSnapshot } from "./approve";

const READ = "billing.read" as const;
const PDF_MAX_BYTES = 10 * 1024 * 1024;
const LIVE = new Set(["approved", "uploaded", "exported", "signed", "delivered", "superseded"]);

export type PdfOutcome = "rendered" | "already_rendered" | "not_approved" | "not_found";

/**
 * Renders an approved version's Forma 2 PDF and attaches it (M2 phase 8).
 * Runs in the worker (`billing.statement.render-pdf`), retried on failure.
 * Idempotent: a version with a PDF is skipped; if two runs race, the second
 * attach loses and its file stays unreferenced (harmless).
 */
export async function renderStatementPdf(
  db: Db,
  ctx: ActorContext,
  deps: { storage: ObjectStorage; renderer: PdfRenderer },
  input: { versionId: string },
): Promise<PdfOutcome> {
  authorize(ctx, READ);
  const parsed = z.uuid().safeParse(input.versionId);
  if (!parsed.success) return "not_found";
  const v = await selectVersionForPdf(db, parsed.data);
  if (!v) return "not_found";
  if (!LIVE.has(v.status) || !v.number || !v.issueDate) return "not_approved";
  if (v.pdfFileId) return "already_rendered";

  const document = (
    v.snapshot as { document?: DocumentSnapshot & { building?: { address: string } } }
  ).document;
  if (!document) return "not_approved";
  const lines = await selectLines(db, v.id);
  const taxed = lines.find((l) => l.vatTreatment === "standard" || l.vatTreatment === "reduced");
  const taxedNetBani = lines
    .filter((l) => l.vatTreatment === "standard" || l.vatTreatment === "reduced")
    .reduce((sum, l) => sum + l.netBani, 0n);
  const exemptRuleId = lines.find(
    (l) => l.vatTreatment === "exempt" || l.vatTreatment === "zero",
  )?.vatRuleId;
  const exemptionText = exemptRuleId
    ? ((await selectVatRules(db)).find((r) => r.id === exemptRuleId)?.legalBasis ?? null)
    : null;

  const html = forma2Html({
    variant: v.source === "milestone" ? "milestone" : "servicing",
    siteAddress: document.building?.address,
    locale: document.locale,
    month: v.month,
    quarterly: "periodFrom" in v.snapshot,
    number: v.number,
    versionNo: v.versionNo,
    issueDate: v.issueDate,
    supplier: document.supplier,
    client: document.client,
    contract: document.contract,
    elevators: document.elevators,
    lines: lines.map((l) => {
      const calc = l.calculation as {
        billableDays?: number;
        daysInMonth?: number;
        override?: unknown;
      };
      return {
        kind: l.kind,
        elevatorId: l.elevatorId,
        description: l.description,
        quantity: l.quantity,
        unit: l.unit,
        netBani: l.netBani,
        // An amount set by hand is not a share of the month: print no "21/31" beside it.
        billableDays: calc.override ? null : (calc.billableDays ?? null),
        daysInMonth: calc.daysInMonth ?? null,
      };
    }),
    netBani: v.netBani,
    vatBani: v.vatBani,
    totalBani: v.totalBani,
    vatRateBp: taxed?.vatRateBp ?? null,
    taxedNetBani,
    exemptionText,
    fontCss: brandFontCss(),
  });
  const bytes = await deps.renderer.render(html, { paper: "A4" });
  const stored = await storeFile(db, ctx, deps.storage, {
    ownerModule: "billing",
    permission: READ,
    originalName: `${v.number}-v${v.versionNo}.pdf`,
    bytes,
    allowedTypes: ["pdf"],
    maxBytes: PDF_MAX_BYTES,
    // Rendered by Gotenberg from our own HTML: served without a malware scan (ADR-063).
    generated: true,
  });
  const attached = await db.transaction(async (tx) => {
    if (!(await attachPdf(tx, v.id, stored.fileId))) return false;
    await recordAudit(tx, ctx, {
      action: "billing.statement.attach_pdf",
      entityType: "statement_version",
      entityId: v.id,
      before: null,
      after: { fileId: stored.fileId, sha256: stored.sha256 },
    });
    return true;
  });
  // A lost race leaves one unreferenced file; it is only readable with billing.read.
  if (!attached)
    logger().warn({ versionId: v.id, fileId: stored.fileId }, "statement PDF rendered twice");
  return attached ? "rendered" : "already_rendered";
}

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

/** A file name safe on Windows and macOS, at most 120 characters. */
export function pdfFileName(number: string, versionNo: number, clientName: string | null): string {
  const client = (clientName ?? "")
    .normalize("NFC")
    .replace(/[\\/:*?"<>|\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80)
    .trim();
  return `${number}-v${versionNo}${client ? ` ${client}` : ""}.pdf`;
}

/**
 * The month's statement PDFs (live versions that have one), for the "all
 * statements as ZIP" download. Checks the permission and the month at once;
 * each file is read from storage only when the caller iterates to it, so a
 * month of 600 PDFs never sits in memory.
 */
export async function monthStatementPdfs(
  db: Db,
  ctx: ActorContext,
  deps: { storage: ObjectStorage },
  input: { month: string },
): Promise<{ count: number; files: AsyncGenerator<{ name: string; bytes: Uint8Array }> }> {
  authorize(ctx, READ);
  const month = monthSchema.parse(input.month);
  const rows = await selectMonthPdfs(db, `${month}-01`);
  if (rows.length > 0) {
    // A bulk read of every client's act: recorded like the other exports.
    await recordAudit(db, ctx, {
      action: "billing.statement.export_pdfs",
      entityType: "billing_period",
      entityId: month,
      before: null,
      after: { files: rows.length },
    });
  }
  async function* files() {
    for (const r of rows) {
      const { bytes } = await readStoredFile(db, ctx, deps.storage, {
        fileId: r.fileId,
        ownerModule: "billing",
        permission: READ,
        maxBytes: PDF_MAX_BYTES,
        servable: true,
      });
      yield { name: pdfFileName(r.number, r.versionNo, r.clientName), bytes };
    }
  }
  return { count: rows.length, files: files() };
}
