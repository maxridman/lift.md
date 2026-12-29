import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type DocumentParties, getDocumentParties } from "@/modules/register";
import { getElevatorsWithOpenItems, getMonthOpenItems } from "@/modules/servicing";
import { type ActorContext, authorize } from "@/platform/actor";
import { addDays, lastDayOfMonth } from "@/platform/dates";
import type { Db, Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { Conflict, PeriodLocked } from "@/platform/problem";

import { actKey } from "../act-key";
import {
  type ApprovalCandidate,
  approveVersion,
  type CompanyProfileRow,
  clearDraftInvoice,
  insertInvoice,
  insertInvoiceContent,
  reserveNumbers,
  selectApprovalCandidates,
  selectClientInvoices,
  selectCompanyProfile,
  selectInvoiceSources,
  setNeedsRegeneration,
  setStatementLive,
  supersedeVersion,
  updateInvoiceTotals,
} from "../db/approval";
import { selectOpenEditStatements } from "../db/act-edits";
import { lockPeriodsExclusive, selectPeriodStatus } from "../db/statements";
import { periodLabel, quarterMonths } from "../periods";
import { approveStatementsSchema } from "../schemas";
import { type Computed, computeMonth } from "./compute-month";
import { actingUser } from "./generate";

const APPROVE = "billing.statement.approve" as const;
const GENERATE = "billing.statement.generate" as const;

export const STATEMENT_APPROVED = "billing.statement.approved.v1";
export const RENDER_PDF_SUBSCRIBER = "billing.statement.render-pdf";

/** Warnings that keep a draft from approval (plan row 7): a missing VAT rule or fee. */
const BLOCKING_WARNINGS = new Set(["NO_VAT_RULE", "ZERO_FEE"]);

export type RefusalReason =
  | "inputs_changed"
  | "needs_regeneration"
  | "blocking_warning"
  | "engine_refused"
  | "contract_missing"
  | "correction_required"
  /** By quarter: an elevator still has a stop or part to decide in its first two months. */
  | "open_items"
  /** Edits of the act are not sent or not decided yet (ADR-114). */
  | "open_edits";

export interface ApprovalResult {
  month: string;
  approved: { statementId: string; number: string; versionId: string }[];
  refused: { statementId: string; reason: RefusalReason }[];
  invoices: number;
}

/** What a printed document needs, frozen into the approved version's snapshot. */
export interface DocumentSnapshot {
  locale: "ro" | "ru";
  supplier: Omit<CompanyProfileRow, "id" | "updatedAt" | "updatedBy">;
  client: DocumentParties["client"];
  contract: DocumentParties["contract"];
  elevators: DocumentParties["elevators"];
}

/** The supplier block printed on a statement, from the company details. */
export function supplierSnapshot(profile: CompanyProfileRow): DocumentSnapshot["supplier"] {
  return {
    legalName: profile.legalName,
    idno: profile.idno,
    vatCode: profile.vatCode,
    officeAddress: profile.officeAddress,
    legalAddress: profile.legalAddress,
    phone: profile.phone,
    email: profile.email,
    website: profile.website,
    iban: profile.iban,
    bankName: profile.bankName,
    signerName: profile.signerName,
  };
}

/**
 * Approves the month's ready drafts (docs/ARCHITECTURE.md section 5.6) in
 * one transaction under the exclusive period lock. Nothing is approved
 * while servicing still has stops or parts to decide. Per statement the
 * inputs are recomputed: a changed hash, a flagged draft or a blocking
 * warning refuses that statement only (and flags it). Approved statements
 * get gapless `SW-YYYY-NNNNN` numbers in contract-number order, the issue
 * date (default: the month's last day) and the due date from the contract's
 * payment terms; any previous live version is superseded; each client's
 * month invoice draft is rebuilt; a PDF job is queued per version.
 * Approving recomputes the inputs, so it also needs the generate permission.
 */
export async function approveStatements(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof approveStatementsSchema>,
  deps: { now?: () => Date } = {},
): Promise<ApprovalResult> {
  authorize(ctx, APPROVE);
  authorize(ctx, GENERATE);
  const data = approveStatementsSchema.parse(input);
  const by = actingUser(ctx, APPROVE);
  const now = (deps.now ?? (() => new Date()))();
  const { month } = data;
  const start = `${month}-01`;
  const issueDate = data.issueDate ?? lastDayOfMonth(month);

  return db.transaction(async (tx) => {
    await lockPeriodsExclusive(tx);
    if ((await selectPeriodStatus(tx, start)) === "closed") throw new PeriodLocked();
    const profile = await selectCompanyProfile(tx);
    if (!profile) throw new Conflict("company_profile_missing");
    const open = await getMonthOpenItems(tx, ctx, { month });
    // A part approved without a price would be left off (ADR-074): it is priced first.
    if (open.reportedIdle > 0 || open.requestedParts > 0 || open.unpricedParts > 0) {
      throw new Conflict("period_not_ready");
    }

    const candidates = await selectApprovalCandidates(tx, start, data.statementIds);
    if (data.statementIds && candidates.length !== new Set(data.statementIds).size) {
      throw new Conflict("not_draft");
    }
    const result: ApprovalResult = { month, approved: [], refused: [], invoices: 0 };
    if (candidates.length === 0) return result;

    const contractIds = [...new Set(candidates.map((c) => c.contractId))];
    const { computed, failed } = await computeMonth(tx, ctx, month, contractIds);
    const hashes = new Map(computed.map((c) => [c.key, c.result.inputsHash]));
    const refusedByEngine = new Set(failed.map((f) => f.key));
    const parties = new Map(
      (await getDocumentParties(tx, ctx, { contractIds })).map((p) => [p.contractId, p]),
    );

    const openEarlier = await quarterlyWithOpenItems(tx, ctx, month, computed);

    const openEdits = await selectOpenEditStatements(
      tx,
      candidates.map((c) => c.statementId),
    );

    const ready: { c: (typeof candidates)[number]; p: DocumentParties }[] = [];
    const toFlag: string[] = [];
    for (const c of candidates) {
      const p = parties.get(c.contractId);
      const key = actKey(c.contractId, c.buildingId);
      const reason: RefusalReason | null = !p
        ? "contract_missing"
        : refusedByEngine.has(key)
          ? "engine_refused"
          : c.liveVersionId && c.draft.correctsVersionId !== c.liveVersionId
            ? "correction_required"
            : openEdits.has(c.statementId)
              ? "open_edits"
              : // A draft for several addresses is split first (ADR-115).
                c.needsRegeneration || (c.buildingId === null && !c.liveVersionId)
                ? "needs_regeneration"
                : hashes.get(key) !== c.draft.inputsHash
                  ? "inputs_changed"
                  : openEarlier.has(key)
                    ? "open_items"
                    : c.draft.warnings.some((w) => BLOCKING_WARNINGS.has(w.code))
                      ? "blocking_warning"
                      : null;
      if (reason) {
        result.refused.push({ statementId: c.statementId, reason });
        if (reason === "inputs_changed" || reason === "engine_refused") toFlag.push(c.statementId);
      } else {
        ready.push({ c, p: p! });
      }
    }
    await setNeedsRegeneration(tx, toFlag, by, now);
    if (toFlag.length > 0) {
      await recordAudit(tx, ctx, {
        action: "billing.statement.flag_inputs_changed",
        entityType: "billing_period",
        entityId: start,
        before: null,
        after: { statementIds: toFlag, by: "approval" },
      });
    }

    // Contract-number order, then the address, makes the numbering predictable for the accountant.
    const natural = (a: string, b: string) => a.localeCompare(b, "ro", { numeric: true });
    ready.sort(
      (a, b) =>
        natural(a.p.contract.number, b.p.contract.number) ||
        natural(a.c.draft.address ?? "", b.c.draft.address ?? ""),
    );
    const year = Number(issueDate.slice(0, 4));
    const needNumbers = ready.filter((r) => r.c.number === null).length;
    let next = needNumbers > 0 ? await reserveNumbers(tx, "statement", year, needNumbers) : 0;
    const supplier = supplierSnapshot(profile);

    for (const { c, p } of ready) {
      const number = c.number ?? `SW-${year}-${String(next++).padStart(5, "0")}`;
      const dueDate = addDays(issueDate, p.contract.paymentTermsDays);
      const document: DocumentSnapshot = {
        locale: p.client.documentLocale,
        supplier,
        client: p.client,
        contract: p.contract,
        elevators: ownElevators(p.elevators, c),
      };
      if (c.liveVersionId) await supersedeVersion(tx, c.liveVersionId, by, now);
      await approveVersion(tx, {
        id: c.draft.id,
        issueDate,
        dueDate,
        snapshot: { ...c.draft.snapshot, document },
        by,
        at: now,
      });
      await setStatementLive(tx, {
        id: c.statementId,
        number,
        issueDate,
        dueDate,
        liveVersionId: c.draft.id,
        totalBani: c.draft.totalBani,
        by,
        at: now,
      });
      await recordAudit(tx, ctx, {
        action: "billing.statement.approve",
        entityType: "statement",
        entityId: c.statementId,
        before: { liveVersionId: c.liveVersionId },
        after: {
          versionId: c.draft.id,
          number,
          issueDate,
          dueDate,
          totalBani: String(c.draft.totalBani),
        },
      });
      await emit(tx, ctx, {
        type: STATEMENT_APPROVED,
        aggregateType: "statement_version",
        aggregateId: c.draft.id,
        payload: { versionId: c.draft.id, statementId: c.statementId, userId: by },
      });
      result.approved.push({ statementId: c.statementId, number, versionId: c.draft.id });
    }

    const clients = new Map(ready.map(({ c, p }) => [c.clientId, p.client.documentLocale]));
    for (const [clientId, locale] of [...clients].sort(([a], [b]) => a.localeCompare(b))) {
      if (await rebuildInvoice(tx, ctx, { clientId, month, locale, by, now })) {
        result.invoices += 1;
      }
    }
    return result;
  });
}

/**
 * The acts billed by quarter whose own elevators still have a stop or a
 * part to decide in the quarter's first two months (ADR-113). The closing
 * month is checked for everybody; these hold up only their own statement.
 */
async function quarterlyWithOpenItems(
  tx: Tx,
  ctx: ActorContext,
  month: string,
  computed: readonly Computed[],
): Promise<Set<string>> {
  const quarterly = computed.filter((c) => c.contract.quarterly);
  if (quarterly.length === 0) return new Set();
  const [fromMonth, toMonth] = quarterMonths(month);
  const open = new Set(
    await getElevatorsWithOpenItems(tx, ctx, {
      elevatorIds: quarterly.flatMap((c) => c.input.units.map((u) => u.elevatorId)),
      fromMonth,
      toMonth,
    }),
  );
  return new Set(
    quarterly.filter((c) => c.input.units.some((u) => open.has(u.elevatorId))).map((c) => c.key),
  );
}

/** The elevators the act bills, for its printed list; all of them on a whole contract's act. */
function ownElevators(all: DocumentSnapshot["elevators"], act: ApprovalCandidate) {
  if (act.buildingId === null) return all;
  const { units } = act.draft.snapshot as { units: { elevatorId: string }[] };
  const own = new Set(units.map((u) => u.elevatorId));
  return all.filter((e) => own.has(e.id));
}

const INVOICE_TEXT = {
  ro: {
    service_fee: (month: string, number: string) =>
      `Deservirea tehnică a ascensoarelor, ${month}, act ${number}`,
    spare_part: (_month: string, number: string) => `Piese de schimb, act ${number}`,
    manual: (_month: string, number: string) => `Lucrări suplimentare, act ${number}`,
    unit: "serv.",
  },
  ru: {
    service_fee: (month: string, number: string) =>
      `Техническое обслуживание лифтов, ${month}, акт ${number}`,
    spare_part: (_month: string, number: string) => `Запасные части, акт ${number}`,
    manual: (_month: string, number: string) => `Дополнительные работы, акт ${number}`,
    unit: "усл.",
  },
} as const;

/**
 * One invoice per client and month (ADR-049): the draft is rebuilt from the
 * client's live statement versions, one line per statement, kind and VAT
 * rule. A non-draft invoice is kept; when the live versions moved on, a new
 * draft version supersedes it. Returns whether anything was written.
 */
async function rebuildInvoice(
  tx: Tx,
  ctx: ActorContext,
  a: { clientId: string; month: string; locale: "ro" | "ru"; by: string; now: Date },
): Promise<boolean> {
  const start = `${a.month}-01`;
  const sources = await selectInvoiceSources(tx, a.clientId, start);
  const versionIds = [...new Set(sources.map((s) => s.versionId))].sort();
  const invoices = await selectClientInvoices(tx, a.clientId, start);
  const latest = invoices[0];
  if (latest && LIVE_INVOICE.has(latest.status) && sameList(latest.versions, versionIds)) {
    return false;
  }

  const totals = sources.reduce(
    (t, s) => ({
      netBani: t.netBani + s.netBani,
      vatBani: t.vatBani + s.vatBani,
      totalBani: t.totalBani + s.totalBani,
    }),
    { netBani: 0n, vatBani: 0n, totalBani: 0n },
  );
  let invoiceId: string;
  if (latest?.status === "draft") {
    invoiceId = latest.id;
    await clearDraftInvoice(tx, invoiceId);
    await updateInvoiceTotals(tx, invoiceId, { ...totals, by: a.by, at: a.now });
  } else {
    invoiceId = newId(a.now);
    await insertInvoice(tx, {
      id: invoiceId,
      clientId: a.clientId,
      periodMonth: start,
      versionNo: (latest?.versionNo ?? 0) + 1,
      status: "draft",
      supersedesId: latest?.id ?? null,
      ...totals,
      createdBy: a.by,
      updatedBy: a.by,
      createdAt: a.now,
      updatedAt: a.now,
    });
  }
  const text = INVOICE_TEXT[a.locale];
  await insertInvoiceContent(
    tx,
    versionIds.map((statementVersionId) => ({ invoiceId, statementVersionId })),
    // A line must carry an amount (invoice_line_amounts_ck); a zero group (a free part) is
    // only on the statement.
    sources
      .filter((s) => s.netBani > 0n)
      .map((s, i) => ({
        id: newId(a.now),
        invoiceId,
        lineNo: i + 1,
        kind: s.kind,
        description: (s.kind === "spare_part"
          ? text.spare_part
          : s.kind === "manual"
            ? text.manual
            : text.service_fee)(periodLabel(a.month, s.quarterly, a.locale), s.number),
        quantity: "1",
        unit: text.unit,
        unitPriceBani: s.netBani,
        netBani: s.netBani,
        vatRuleId: s.vatRuleId,
        vatTreatment: s.vatTreatment,
        vatRateBp: s.vatRateBp,
        vatBani: s.vatBani,
        totalBani: s.totalBani,
      })),
  );
  await recordAudit(tx, ctx, {
    action: "billing.invoice.rebuild",
    entityType: "invoice",
    entityId: invoiceId,
    before: latest ? { id: latest.id, status: latest.status, versions: latest.versions } : null,
    after: { versions: versionIds, totalBani: String(totals.totalBani) },
  });
  return true;
}

const LIVE_INVOICE = new Set(["approved", "uploaded", "exported", "signed", "delivered"]);

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);
