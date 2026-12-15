import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { getClient, getDocumentParties } from "@/modules/register";
import { getMilestoneForBilling, linkMilestoneStatement } from "@/modules/sales";
import { type ActorContext, authorize } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { Conflict, PeriodLocked } from "@/platform/problem";

import {
  approveVersion,
  insertInvoice,
  insertInvoiceContent,
  reserveNumbers,
  selectCompanyProfile,
  selectIssuedMilestone,
  setStatementLive,
} from "../db/approval";
import { setInvoiceStatus } from "../db/efactura";
import {
  ensurePeriod,
  insertLines,
  insertStatements,
  insertVersions,
  lockPeriodsExclusive,
  selectPeriodStatus,
} from "../db/statements";
import { computeMilestoneStatement, type VatTreatment } from "../engine";
import { issueMilestoneSchema } from "../schemas";
import { type DocumentSnapshot, STATEMENT_APPROVED, supplierSnapshot } from "./approve";
import { actingUser } from "./generate";
import { projectWorkVatRule } from "./vat-rules";

const APPROVE = "billing.statement.approve" as const;
const GENERATE = "billing.statement.generate" as const;
const CONTRACT_READ = "sales.contract.read" as const;

export interface MilestoneIssueResult {
  statementId: string;
  number: string;
  versionId: string;
  invoiceId: string | null;
  /** True when the milestone already had its statement: nothing was written. */
  alreadyIssued: boolean;
}

const INVOICE_TEXT = {
  ro: { line: (label: string, number: string) => `${label}, act ${number}`, unit: "serv." },
  ru: { line: (label: string, number: string) => `${label}, акт ${number}`, unit: "усл." },
} as const;

/**
 * Issues a due sales-contract milestone (M8, ADR-061): one approved
 * statement of works with a single `project_work` line, numbered from the
 * shared SW sequence, and its own approved invoice for e-Factura, in one
 * transaction under the exclusive period lock. The milestone amount is
 * gross; the pure engine splits the VAT out by the building's
 * installation-work rule, which must still be the offer's. Idempotent: a
 * milestone that already has its statement returns it unchanged.
 */
export async function issueMilestoneStatement(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof issueMilestoneSchema>,
  deps: { now?: () => Date } = {},
): Promise<MilestoneIssueResult> {
  authorize(ctx, APPROVE);
  authorize(ctx, GENERATE);
  authorize(ctx, CONTRACT_READ);
  const data = issueMilestoneSchema.parse(input);
  const by = actingUser(ctx, APPROVE);
  const now = (deps.now ?? (() => new Date()))();
  const today = todayInChisinau(now);
  const issueDate = data.issueDate ?? today;
  if (issueDate > today) throw new Conflict("issue_date_in_future");
  // Back-dating reaches at most the previous month (an open one, checked below):
  // the date picks the VAT rule, the number's year and the period.
  if (issueDate < previousMonthStart(today)) throw new Conflict("issue_date_too_old");
  const month = `${issueDate.slice(0, 7)}-01`;

  return db.transaction(async (tx) => {
    await lockPeriodsExclusive(tx);
    const m = await getMilestoneForBilling(tx, ctx, { milestoneId: data.milestoneId });
    if (m.statementId) {
      const issued = await selectIssuedMilestone(tx, m.statementId);
      return { statementId: m.statementId, ...issued, alreadyIssued: true };
    }
    if (m.contractStatus === "cancelled") throw new Conflict("contract_cancelled");
    if (!m.registerContractId) throw new Conflict("contract_not_registered");
    const due = m.dueAt !== null || (m.dueKind === "date" && m.dueOn !== null && m.dueOn <= today);
    if (!due) throw new Conflict("milestone_not_due");
    if ((await selectPeriodStatus(tx, month)) === "closed") throw new PeriodLocked();
    const profile = await selectCompanyProfile(tx);
    if (!profile) throw new Conflict("company_profile_missing");

    const client = await getClient(tx, ctx, m.clientId);
    const building = client.buildings.find((b) => b.id === m.buildingId);
    if (!building) throw new Conflict("building_missing");
    const rule = await projectWorkVatRule(tx, building.type, issueDate);
    if (!rule) throw new Conflict("no_vat_rule");
    // An offer's milestones bill with the VAT the offer was priced with; a contract
    // made by hand (ADR-082) has no offer and bills with today's rule for the building.
    if (
      m.origin === "offer" &&
      (!m.offerVat || m.offerVat.treatment !== rule.treatment || m.offerVat.rateBp !== rule.rateBp)
    ) {
      throw new Conflict("vat_changed_since_offer");
    }
    const [parties] = await getDocumentParties(tx, ctx, { contractIds: [m.registerContractId] });
    if (!parties) throw new Conflict("contract_missing");

    const computed = computeMilestoneStatement({
      milestoneId: m.id,
      label: m.label,
      contractNumber: parties.contract.number,
      offerNumber: m.offerNumber,
      grossBani: m.amountBani,
      vat: { ruleId: rule.id, treatment: rule.treatment as VatTreatment, rateBp: rule.rateBp },
      issueDate,
      paymentTermsDays: parties.contract.paymentTermsDays,
    });
    const year = Number(issueDate.slice(0, 4));
    const number = `SW-${year}-${String(await reserveNumbers(tx, "statement", year, 1)).padStart(5, "0")}`;
    const statementId = newId(now);
    const versionId = newId(now);
    const audit = { createdBy: by, updatedBy: by, createdAt: now, updatedAt: now };
    const document: DocumentSnapshot & { building: { address: string } } = {
      locale: parties.client.documentLocale,
      supplier: supplierSnapshot(profile),
      client: parties.client,
      contract: parties.contract,
      elevators: [],
      building: { address: `${building.addressLine}, ${building.locality}` },
    };

    await ensurePeriod(tx, month);
    await insertStatements(tx, [
      {
        id: statementId,
        contractId: m.registerContractId,
        clientId: m.clientId,
        periodMonth: month,
        source: "milestone",
        milestoneId: m.id,
        ...audit,
      },
    ]);
    const { line, totals } = computed;
    await insertVersions(tx, [
      {
        id: versionId,
        statementId,
        versionNo: 1,
        netBani: totals.netBani,
        vatBani: totals.vatBani,
        totalBani: totals.grossBani,
        inputsHash: computed.inputsHash,
        engineVersion: computed.engineVersion,
        snapshot: { milestone: { id: m.id, label: m.label, offerNumber: m.offerNumber } },
        ...audit,
      },
    ]);
    await insertLines(tx, [
      {
        id: newId(now),
        statementVersionId: versionId,
        lineNo: 1,
        kind: line.kind,
        buildingId: m.buildingId,
        sourceType: "contract_milestone",
        sourceId: m.id,
        description: line.description,
        quantity: line.quantity,
        unit: line.unit,
        unitPriceBani: line.unitPriceBani,
        netBani: line.netBani,
        vatRuleId: line.vatRuleId,
        vatTreatment: line.vatTreatment,
        vatRateBp: line.vatRateBp,
        vatBani: line.vatBani,
        totalBani: line.grossBani,
        calculation: { engine: computed.engineVersion, grossBani: String(line.grossBani) },
      },
    ]);
    await approveVersion(tx, {
      id: versionId,
      issueDate,
      dueDate: computed.dueDate,
      snapshot: {
        milestone: { id: m.id, label: m.label, offerNumber: m.offerNumber },
        document,
      },
      by,
      at: now,
    });
    await setStatementLive(tx, {
      id: statementId,
      number,
      issueDate,
      dueDate: computed.dueDate,
      liveVersionId: versionId,
      totalBani: totals.grossBani,
      by,
      at: now,
    });
    await linkMilestoneStatement(tx, ctx, { milestoneId: m.id, statementId, number }, deps);

    const invoiceId = newId(now);
    const text = INVOICE_TEXT[parties.client.documentLocale];
    await insertInvoice(tx, {
      id: invoiceId,
      clientId: m.clientId,
      periodMonth: month,
      versionNo: 1,
      status: "draft",
      source: "milestone",
      milestoneId: m.id,
      netBani: totals.netBani,
      vatBani: totals.vatBani,
      totalBani: totals.grossBani,
      ...audit,
    });
    await insertInvoiceContent(
      tx,
      [{ invoiceId, statementVersionId: versionId }],
      [
        {
          id: newId(now),
          invoiceId,
          lineNo: 1,
          kind: "project_work",
          description: text.line(m.label, number),
          quantity: "1",
          unit: text.unit,
          unitPriceBani: line.netBani,
          netBani: line.netBani,
          vatRuleId: line.vatRuleId,
          vatTreatment: line.vatTreatment,
          vatRateBp: line.vatRateBp,
          vatBani: line.vatBani,
          totalBani: line.grossBani,
        },
      ],
    );
    await setInvoiceStatus(tx, invoiceId, ["draft"], "approved", by, now);

    await recordAudit(tx, ctx, {
      action: "billing.milestone.issue",
      entityType: "statement",
      entityId: statementId,
      before: null,
      after: {
        milestoneId: m.id,
        versionId,
        invoiceId,
        number,
        issueDate,
        dueDate: computed.dueDate,
        netBani: String(totals.netBani),
        vatBani: String(totals.vatBani),
        totalBani: String(totals.grossBani),
      },
    });
    await emit(tx, ctx, {
      type: STATEMENT_APPROVED,
      aggregateType: "statement_version",
      aggregateId: versionId,
      payload: { versionId, statementId, userId: by, source: "milestone" },
    });
    return { statementId, number, versionId, invoiceId, alreadyIssued: false };
  });
}

/** First day of the month before `today` (YYYY-MM-DD). */
function previousMonthStart(today: string): string {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  return m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`;
}
