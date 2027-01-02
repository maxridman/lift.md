"use server";

import {
  sendDebtorReminders,
  sendDebtorRemindersSchema,
  addReceivable,
  addReceivableSchema,
  decideDeferral,
  decideDeferralSchema,
  requestDeferral,
  requestDeferralSchema,
  createReceivableType,
  createReceivableTypeSchema,
  updateReceivableType,
  updateReceivableTypeSchema,
  voidReceivable,
  voidReceivableSchema,
  type AllocationPlan,
  addManualCharge,
  allocatePayment,
  allocatePaymentSchema,
  recordPayment,
  recordPaymentSchema,
  reverseAllocation,
  reverseAllocationSchema,
  voidPayment,
  voidPaymentSchema,
  addManualChargeSchema,
  approveStatements,
  approveStatementsSchema,
  changeLineAmount,
  changeLineAmountSchema,
  closePeriod,
  closePeriodSchema,
  companyProfileSchema,
  createCorrection,
  createCorrectionSchema,
  createVatRule,
  createVatRuleSchema,
  discardDrafts,
  discardDraftsSchema,
  efacturaSettingsSchema,
  issueInvoices,
  issueInvoicesSchema,
  issueMilestoneSchema,
  issueMilestoneStatement,
  sendDocuments,
  sendDocumentsSchema,
  sendStatementDocuments,
  sendStatementDocumentsSchema,
  markInvoicesExported,
  markInvoicesExportedSchema,
  requestEFacturaUpload,
  saveEFacturaSettings,
  sendToEFacturaSchema,
  generatePeriod,
  generatePeriodSchema,
  reopenPeriod,
  removeManualCharge,
  removeManualChargeSchema,
  reopenPeriodSchema,
  resetLineAmount,
  resetLineAmountSchema,
  saveCompanyProfile,
  splitStatement,
  splitStatementSchema,
} from "@/modules/billing";
import { appSecretBox, efacturaMode } from "@/composition";
import { runAction } from "@/modules/identity";
import { type ActorContext, can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { Conflict } from "@/platform/problem";

/**
 * Billing screens' actions (M2 phases 7 and 8). The services authorize,
 * validate, lock and audit. Generation runs in the request: one
 * transaction, well under a second for 214 contracts; the worker job is for
 * automation. Generating twice is harmless (an unchanged hash writes
 * nothing). Approval assigns numbers, so it carries an idempotency key: a
 * double submit replays the first result instead of approving twice.
 */
const BILLING = { revalidate: ["/[locale]/billing"] } as const;

export async function generatePeriodAction(raw: unknown) {
  return runAction(
    raw,
    generatePeriodSchema,
    (ctx, i, tx) => generatePeriod(tx ?? getDb(), ctx, i),
    { ...BILLING, name: "billing.generatePeriod" },
  );
}

export async function approveStatementsAction(raw: unknown) {
  return runAction(
    raw,
    approveStatementsSchema,
    (ctx, i, tx) => approveStatements(tx ?? getDb(), ctx, i),
    { ...BILLING, name: "billing.approveStatements", idempotency: { scope: "billing.approve" } },
  );
}

export async function createVatRuleAction(raw: unknown) {
  return runAction(raw, createVatRuleSchema, (ctx, i, tx) => createVatRule(tx ?? getDb(), ctx, i), {
    ...BILLING,
    name: "billing.createVatRule",
  });
}

export async function saveCompanyProfileAction(raw: unknown) {
  return runAction(
    raw,
    companyProfileSchema,
    (ctx, i, tx) => saveCompanyProfile(tx ?? getDb(), ctx, i),
    { ...BILLING, name: "billing.saveCompanyProfile" },
  );
}

/** Closing again answers `already_closed`, so no idempotency key is needed. */
export async function closePeriodAction(raw: unknown) {
  return runAction(raw, closePeriodSchema, (ctx, i, tx) => closePeriod(tx ?? getDb(), ctx, i), {
    ...BILLING,
    name: "billing.closePeriod",
  });
}

export async function reopenPeriodAction(raw: unknown) {
  return runAction(raw, reopenPeriodSchema, (ctx, i, tx) => reopenPeriod(tx ?? getDb(), ctx, i), {
    ...BILLING,
    name: "billing.reopenPeriod",
  });
}

/** A second click finds the draft and answers `draft_exists`. */
export async function createCorrectionAction(raw: unknown) {
  return runAction(
    raw,
    createCorrectionSchema,
    (ctx, i, tx) => createCorrection(tx ?? getDb(), ctx, i),
    { ...BILLING, name: "billing.createCorrection" },
  );
}

/** Numbers are given out, but a second click finds the act withdrawn and answers `not_approved`. */
export async function splitStatementAction(raw: unknown) {
  return runAction(raw, splitStatementSchema, (ctx, i) => splitStatement(getDb(), ctx, i), {
    ...BILLING,
    name: "billing.splitStatement",
  });
}

/** Only the acts the line is on: no other draft changes and no deleted act comes back (ADR-115). */
function generateActsAgain(
  ctx: ActorContext,
  { month, contractId, acts }: Awaited<ReturnType<typeof addManualCharge>>,
) {
  const scope = { acts: new Set(acts), siblings: false };
  return generatePeriod(getDb(), ctx, { month, contractIds: [contractId] }, { scope });
}

/**
 * A manual line, then its act is generated again so a draft shows it at once
 * (generation is harmless to repeat; an approved statement only turns stale).
 */
export async function addManualChargeAction(raw: unknown) {
  return runAction(
    raw,
    addManualChargeSchema,
    async (ctx, i) => {
      const added = await addManualCharge(getDb(), ctx, i);
      await generateActsAgain(ctx, added);
      return { chargeId: added.chargeId };
    },
    { ...BILLING, name: "billing.addManualCharge" },
  );
}

export async function removeManualChargeAction(raw: unknown) {
  return runAction(
    raw,
    removeManualChargeSchema,
    async (ctx, i) => {
      const removed = await removeManualCharge(getDb(), ctx, i);
      await generateActsAgain(ctx, removed);
      return { chargeId: removed.chargeId };
    },
    { ...BILLING, name: "billing.removeManualCharge" },
  );
}

/** One line's amount on a draft (ADR-104); the service recomputes the draft in the same transaction. */
/** Amounts on an act change through its edits, with approval (ADR-114), except for holders of the right. */
function onlyDirect(ctx: ActorContext) {
  if (!can(ctx, "register.billed.direct")) throw new Conflict("needs_act_edit");
}

export async function changeLineAmountAction(raw: unknown) {
  return runAction(
    raw,
    changeLineAmountSchema,
    (ctx, i) => {
      onlyDirect(ctx);
      return changeLineAmount(getDb(), ctx, i);
    },
    {
      revalidate: ["/[locale]/billing", "/[locale]/register"],
      name: "billing.changeLineAmount",
    },
  );
}

export async function resetLineAmountAction(raw: unknown) {
  return runAction(
    raw,
    resetLineAmountSchema,
    (ctx, i) => {
      onlyDirect(ctx);
      return resetLineAmount(getDb(), ctx, i);
    },
    {
      ...BILLING,
      name: "billing.resetLineAmount",
    },
  );
}

/** Deleting again answers `not_draft`, so no idempotency key is needed. */
export async function discardDraftsAction(raw: unknown) {
  return runAction(raw, discardDraftsSchema, (ctx, i) => discardDrafts(getDb(), ctx, i), {
    ...BILLING,
    name: "billing.discardDrafts",
  });
}

/** Issuing twice is harmless: the second run finds no drafts. */
export async function issueInvoicesAction(raw: unknown) {
  return runAction(raw, issueInvoicesSchema, (ctx, i) => issueInvoices(getDb(), ctx, i), {
    ...BILLING,
    name: "billing.issueInvoices",
  });
}

/** Only queues the upload: the worker talks to e-Factura (ADR-054). */
export async function sendToEFacturaAction(raw: unknown) {
  return runAction(
    raw,
    sendToEFacturaSchema,
    (ctx, i) => requestEFacturaUpload(getDb(), ctx, i, { mode: efacturaMode() }),
    { ...BILLING, name: "billing.sendToEFactura" },
  );
}

export async function markInvoicesExportedAction(raw: unknown) {
  return runAction(
    raw,
    markInvoicesExportedSchema,
    (ctx, i) => markInvoicesExported(getDb(), ctx, i),
    { ...BILLING, name: "billing.markInvoicesExported" },
  );
}

export async function saveEFacturaSettingsAction(raw: unknown) {
  return runAction(
    raw,
    efacturaSettingsSchema,
    (ctx, i) => saveEFacturaSettings(getDb(), ctx, i, { box: appSecretBox() }),
    { ...BILLING, name: "billing.saveEFacturaSettings" },
  );
}

/**
 * Payments (M2 phase 11, ADR-055). Recording and allocating carry an
 * idempotency key: a double submit replays the first result instead of
 * recording the money twice. Reversing and voiding answer
 * `already_reversed` / `payment_voided` when repeated.
 */
const plain = (list: readonly AllocationPlan[]) =>
  list.map((a) => ({ ...a, amountBani: a.amountBani.toString() }));

export async function recordPaymentAction(raw: unknown) {
  return runAction(
    raw,
    recordPaymentSchema,
    // The stored replay is JSON: amounts leave as text.
    async (ctx, i, tx) => {
      const r = await recordPayment(tx ?? getDb(), ctx, i);
      return { paymentId: r.paymentId, allocated: plain(r.allocated) };
    },
    { ...BILLING, name: "billing.recordPayment", idempotency: { scope: "billing.payment" } },
  );
}

export async function allocatePaymentAction(raw: unknown) {
  return runAction(
    raw,
    allocatePaymentSchema,
    async (ctx, i, tx) => ({
      allocated: plain((await allocatePayment(tx ?? getDb(), ctx, i)).allocated),
    }),
    { ...BILLING, name: "billing.allocatePayment", idempotency: { scope: "billing.allocate" } },
  );
}

export async function reverseAllocationAction(raw: unknown) {
  return runAction(raw, reverseAllocationSchema, (ctx, i) => reverseAllocation(getDb(), ctx, i), {
    ...BILLING,
    name: "billing.reverseAllocation",
  });
}

export async function voidPaymentAction(raw: unknown) {
  return runAction(raw, voidPaymentSchema, (ctx, i) => voidPayment(getDb(), ctx, i), {
    ...BILLING,
    name: "billing.voidPayment",
  });
}

/** M8: issue a due sales milestone's statement and invoice (idempotent per milestone). */
export async function issueMilestoneAction(raw: unknown) {
  return runAction(
    raw,
    issueMilestoneSchema,
    (ctx, i, tx) => issueMilestoneStatement(tx ?? getDb(), ctx, i),
    { revalidate: ["/[locale]/billing"], name: "billing.issueMilestone" },
  );
}

/** Emails a month's documents to clients (M8 phase 4, billing.email.send). */
export async function sendDocumentsAction(raw: unknown) {
  // A stored idempotent result is plain JSON: counts only.
  return runAction(
    raw,
    sendDocumentsSchema,
    async (ctx, i, tx) => {
      const r = await sendDocuments(tx ?? getDb(), ctx, i);
      return { queued: r.queued, skipped: r.skipped.length };
    },
    {
      revalidate: ["/[locale]/billing"],
      name: "billing.sendDocuments",
      idempotency: { scope: "billing.sendDocuments" },
    },
  );
}

/** Emails one statement's documents to its client (M8 phase 4, billing.email.send). */
export async function sendStatementDocumentsAction(raw: unknown) {
  return runAction(
    raw,
    sendStatementDocumentsSchema,
    (ctx, i, tx) => sendStatementDocuments(tx ?? getDb(), ctx, i),
    {
      revalidate: ["/[locale]/billing"],
      name: "billing.sendStatementDocuments",
      idempotency: { scope: "billing.sendStatementDocuments" },
    },
  );
}

/** CRM revision 1, remark 9: a receivable added by hand (idempotent per submit). */
export async function addReceivableAction(raw: unknown) {
  return runAction(raw, addReceivableSchema, (ctx, i, tx) => addReceivable(tx ?? getDb(), ctx, i), {
    ...BILLING,
    name: "billing.addReceivable",
    idempotency: { scope: "billing.receivable" },
  });
}

export async function voidReceivableAction(raw: unknown) {
  return runAction(raw, voidReceivableSchema, (ctx, i) => voidReceivable(getDb(), ctx, i), {
    ...BILLING,
    name: "billing.voidReceivable",
  });
}

/** Due date deferrals (CRM revision 2 PR H, ADR-085). */
export async function requestDeferralAction(raw: unknown) {
  return runAction(raw, requestDeferralSchema, (ctx, i) => requestDeferral(getDb(), ctx, i), {
    ...BILLING,
    name: "billing.requestDeferral",
  });
}

export async function decideDeferralAction(raw: unknown) {
  return runAction(raw, decideDeferralSchema, (ctx, i) => decideDeferral(getDb(), ctx, i), {
    ...BILLING,
    name: "billing.decideDeferral",
  });
}

/** Receivable types (Accountant and Admin, billing.receivable_type.manage). */
export async function createReceivableTypeAction(raw: unknown) {
  return runAction(
    raw,
    createReceivableTypeSchema,
    (ctx, i) => createReceivableType(getDb(), ctx, i),
    { ...BILLING, name: "billing.createReceivableType" },
  );
}

export async function updateReceivableTypeAction(raw: unknown) {
  return runAction(
    raw,
    updateReceivableTypeSchema,
    (ctx, i) => updateReceivableType(getDb(), ctx, i),
    { ...BILLING, name: "billing.updateReceivableType" },
  );
}

/** Debtor reminders by SMS and email (CRM revision 2 PR H2, ADR-086). */
export async function sendDebtorRemindersAction(raw: unknown) {
  return runAction(
    raw,
    sendDebtorRemindersSchema,
    (ctx, i) => sendDebtorReminders(getDb(), ctx, i),
    { ...BILLING, name: "billing.sendDebtorReminders" },
  );
}
