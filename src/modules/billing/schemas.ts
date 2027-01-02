import { z } from "zod";

import { addDays, lastDayOfMonth } from "@/platform/dates";
import { baniSchema, lineWithinLimit } from "@/platform/money";

import { isEFacturaEndpoint } from "./efactura/endpoint";

/** Input schemas of the billing module, shared by services, actions and forms. */

export const BUILDING_TYPES = ["commercial", "residential"] as const;
export const LINE_KINDS = ["manual", "project_work", "service_fee", "spare_part"] as const;
export const VAT_TREATMENTS = ["exempt", "reduced", "standard", "zero"] as const;

export const createVatRuleSchema = z
  .object({
    buildingType: z.enum(BUILDING_TYPES),
    lineKind: z.enum(LINE_KINDS),
    treatment: z.enum(VAT_TREATMENTS),
    /** Basis points: 2000 = 20 %. */
    rateBp: z.number().int().min(0).max(10_000),
    efacturaVatCode: z.string().trim().min(1).max(20).nullish(),
    legalBasis: z.string().trim().min(3).max(300),
    effectiveFrom: z.iso.date(),
  })
  .superRefine((v, issue) => {
    const noRate = v.treatment === "exempt" || v.treatment === "zero";
    if (noRate !== (v.rateBp === 0)) {
      issue.addIssue({ code: "custom", path: ["rateBp"], message: "errors.vatRate" });
    }
  });

/** A billing month as YYYY-MM (Europe/Chisinau calendar). */
export const billingMonthSchema = z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/);

/**
 * Generate a month: every billable contract, or only the listed ones (the
 * accountant ticks clients on the month screen, CRM revision 1 remark 8).
 * Statements of contracts not listed stay as they are.
 */
export const generatePeriodSchema = z
  .object({
    month: billingMonthSchema,
    contractIds: z.array(z.uuid()).min(1).max(5000).optional(),
    /** Only these acts (ADR-115): the contract's other addresses stay as they are. */
    statementIds: z.array(z.uuid()).min(1).max(5000).optional(),
  })
  .refine((v) => !(v.contractIds && v.statementIds), { path: ["statementIds"] });

/**
 * Bulk approval (M2 phase 8): all ready drafts of the month or the listed
 * statements. The issue date defaults to the month's last day and may not
 * fall before the month.
 */
export const approveStatementsSchema = z
  .object({
    month: billingMonthSchema,
    statementIds: z.array(z.uuid()).min(1).max(2000).optional(),
    issueDate: z.iso.date().optional(),
  })
  .refine((v) => !v.issueDate || v.issueDate >= `${v.month}-01`, {
    path: ["issueDate"],
    message: "errors.issueDateBeforeMonth",
  })
  // A far-off date would open a numbering year early: at most 60 days after the month.
  .refine((v) => !v.issueDate || v.issueDate <= addDays(lastDayOfMonth(v.month), 60), {
    path: ["issueDate"],
    message: "errors.issueDateTooLate",
  });

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullish();

/** The supplier details printed on documents (ADR-052). */
export const companyProfileSchema = z.object({
  legalName: z.string().trim().min(2).max(200),
  idno: z
    .string()
    .trim()
    .regex(/^[0-9]{13}$/, "errors.idno"),
  vatCode: optionalText(20),
  officeAddress: z.string().trim().min(5).max(300),
  legalAddress: z.string().trim().min(5).max(300),
  phone: optionalText(60),
  email: optionalText(200),
  website: optionalText(200),
  iban: optionalText(34),
  bankName: optionalText(200),
  signerName: z.string().trim().min(2).max(120),
});

/** A reason the audit log keeps (reopen, correction, manual line). */
export const reasonSchema = z.string().trim().min(5).max(500);

/** Closing a month (M2 phase 9, ADR-025). */
export const closePeriodSchema = z.object({ month: billingMonthSchema });

/** Reopening a closed month always needs a reason. */
export const reopenPeriodSchema = z.object({ month: billingMonthSchema, reason: reasonSchema });

/** A new draft version that corrects an approved statement. */
export const createCorrectionSchema = z.object({
  statementId: z.uuid(),
  reason: reasonSchema,
});

/** Splits an approved act over several addresses into one per address (ADR-115). */
export const splitStatementSchema = z.object({
  statementId: z.uuid(),
  reason: reasonSchema,
});

/** A manual line on a statement's month (M2 phase 9), with a reason. */
export const addManualChargeSchema = z
  .object({
    statementId: z.uuid(),
    elevatorId: z.uuid(),
    description: z.string().trim().min(3).max(300),
    /** Up to 3 decimals, as text (no floats). */
    quantity: z
      .string()
      .trim()
      .regex(/^[0-9]{1,9}(\.[0-9]{1,3})?$/, "errors.quantity")
      .refine((q) => Number(q) > 0, "errors.quantity"),
    unit: z.string().trim().min(1).max(20),
    unitPriceBani: baniSchema,
    reason: reasonSchema,
  })
  .refine((v) => lineWithinLimit(v.quantity, v.unitPriceBani), {
    path: ["unitPriceBani"],
    message: "errors.lineTooLarge",
  });

export const removeManualChargeSchema = z.object({ chargeId: z.uuid(), reason: reasonSchema });

/** How long a new amount on a fee line lasts (ADR-104). */
export const LINE_AMOUNT_SCOPES = ["month", "onward"] as const;

/**
 * A new amount for an elevator's fee on a draft: for this month only (the
 * line's net amount) or from this month on (the contract's monthly fee).
 */
export const changeLineAmountSchema = z
  .object({
    statementId: z.uuid(),
    contractUnitId: z.uuid(),
    scope: z.enum(LINE_AMOUNT_SCOPES),
    amountBani: baniSchema,
    reason: reasonSchema,
  })
  .refine((v) => lineWithinLimit("1", v.amountBani), {
    path: ["amountBani"],
    message: "errors.lineTooLarge",
  });

/** Back to the computed amount. */
export const resetLineAmountSchema = z.object({
  statementId: z.uuid(),
  contractUnitId: z.uuid(),
  reason: reasonSchema,
});

/** Deletes a month's drafts, or only the listed statements' drafts, with a reason. */
export const discardDraftsSchema = z.object({
  month: billingMonthSchema,
  statementIds: z.array(z.uuid()).min(1).max(1000).optional(),
  reason: reasonSchema,
});

const invoiceIdsSchema = z.array(z.uuid()).min(1).max(500);

/** Issuing turns the month's draft invoices into approved ones (M2 phase 10). */
export const issueInvoicesSchema = z.object({ month: billingMonthSchema });

/** Queues approved invoices (all of the month's, or the listed ones) for e-Factura. */
export const sendToEFacturaSchema = z.object({
  month: billingMonthSchema,
  invoiceIds: invoiceIdsSchema.optional(),
});

/** The accountant uploaded these approved invoices by hand (the XML export). */
export const markInvoicesExportedSchema = z.object({
  month: billingMonthSchema,
  invoiceIds: invoiceIdsSchema,
});

/**
 * The e-Factura API user (ADR-054). The password is write-only: left empty
 * it keeps the stored one. The endpoint must be https on an SFS domain.
 */
export const efacturaSettingsSchema = z.object({
  username: z.string().trim().min(3).max(100),
  password: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(6).max(200).optional(),
  ),
  endpoint: z
    .string()
    .trim()
    .refine((value) => isEFacturaEndpoint(value), { message: "errors.efacturaEndpoint" }),
});

/** Payments (M2 phase 11, ADR-055). Amounts in bani; dates are business dates. */
const isoDateSchema = z.iso.date();
const positiveBani = baniSchema.refine((v) => v > 0n, "errors.amountPositive");

/**
 * One allocation: to an approved statement, or (CRM revision 1, remark 9)
 * to a receivable added by hand. Exactly one of the two ids.
 */
const allocationItemSchema = z.union([
  z.object({ statementId: z.uuid(), amountBani: positiveBani }),
  z.object({ receivableId: z.uuid(), amountBani: positiveBani }),
]);

const allocationTarget = (a: z.output<typeof allocationItemSchema>) =>
  "statementId" in a ? `s:${a.statementId}` : `r:${a.receivableId}`;

const allocationListSchema = z
  .array(allocationItemSchema)
  .min(1)
  .max(200)
  .refine((list) => new Set(list.map(allocationTarget)).size === list.length, {
    message: "errors.duplicateStatement",
  });

export const allocationRequestSchema = z.union([
  z.literal("oldest"),
  z.literal("none"),
  allocationListSchema,
]);

export const recordPaymentSchema = z.object({
  clientId: z.uuid(),
  // Older money belongs to the opening balances import, not to this form.
  receivedOn: isoDateSchema.refine((d) => d >= "2020-01-01", "errors.receivedTooOld"),
  amountBani: positiveBani,
  method: z.enum(["bank_transfer", "cash", "offset", "other"]),
  reference: optionalText(300),
  /** Oldest due first (default), nothing yet, or the listed statements. */
  allocate: allocationRequestSchema.default("oldest"),
  /**
   * What the payment is against (CRM revision 1, remark 10): a receivable
   * type. Oldest-first then pays only open items of that type.
   */
  againstTypeId: z
    .uuid()
    .nullish()
    .or(z.literal("").transform(() => null)),
});

/** Bank matching (M3): statements quoted in a payment purpose, and open ones of known payers. */
export const matchableStatementsSchema = z.object({
  numbers: z.array(z.string().min(1).max(40)).max(500).default([]),
  /** e-Factura numbers as `SERIA:digits` (bank `efacturaKey`). */
  efactura: z
    .array(z.string().regex(/^[A-Z]{1,20}:\d{1,30}$/))
    .max(500)
    .default([]),
  clientIds: z.array(z.uuid()).max(500).default([]),
});

/** A payment from a matched bank line (M3, ADR-057): one active payment per line. */
export const recordBankPaymentSchema = z.object({
  bankTransactionId: z.uuid(),
  clientId: z.uuid(),
  receivedOn: isoDateSchema.refine((d) => d >= "2020-01-01", "errors.receivedTooOld"),
  amountBani: positiveBani,
  reference: optionalText(300),
  allocate: allocationRequestSchema.default("oldest"),
});

export const allocatePaymentSchema = z.object({
  paymentId: z.uuid(),
  allocate: z.union([z.literal("oldest"), allocationListSchema]),
});

export const reverseAllocationSchema = z.object({
  allocationId: z.uuid(),
  reason: reasonSchema.optional(),
});

export const voidPaymentSchema = z.object({ paymentId: z.uuid(), reason: reasonSchema });
export const voidBankPaymentSchema = z.object({
  bankTransactionId: z.uuid(),
  reason: reasonSchema,
});

export const listPaymentsSchema = z.object({
  clientId: z.uuid().optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  limit: z.number().int().min(1).max(500).default(200),
});

export const clientAccountSchema = z.object({ clientId: z.uuid() });

/** `billing:reproduce`: every version, or one month's (M2 phase 12). */
export const reproduceSchema = z.object({ month: billingMonthSchema.optional() });

/** M8 (ADR-061): issue a due sales milestone's statement and invoice; the issue date defaults to today. */
export const issueMilestoneSchema = z.object({
  milestoneId: z.uuid(),
  issueDate: z.iso.date().optional(),
});

// Document emails (M8 phase 4): a month's documents (optionally some clients), or one statement's.
export const sendDocumentsSchema = z.object({
  month: billingMonthSchema,
  clientIds: z.array(z.uuid()).max(5000).optional(),
});
export const sendStatementDocumentsSchema = z.object({ statementId: z.uuid() });
export const documentEmailsSchema = z.union([
  z.object({ month: billingMonthSchema }),
  z.object({ statementId: z.uuid() }),
]);

/** Receivable types (CRM revision 1, remark 9, ADR-074): one managed list. */
const typeName = z.string().trim().min(1).max(80);
export const createReceivableTypeSchema = z.object({ name: typeName });
export const updateReceivableTypeSchema = z.object({
  typeId: z.uuid(),
  name: typeName,
  archived: z.boolean().default(false),
});

/** A receivable added by hand: money owed that no statement bills. */
export const addReceivableSchema = z
  .object({
    clientId: z.uuid(),
    typeId: z.uuid(),
    description: z.string().trim().min(1).max(500),
    amountBani: positiveBani,
    issueDate: isoDateSchema.refine((d) => d >= "2020-01-01", "errors.receivedTooOld"),
    dueDate: isoDateSchema,
  })
  .refine((v) => v.dueDate >= v.issueDate, {
    path: ["dueDate"],
    message: "errors.dueBeforeIssue",
  });

export const voidReceivableSchema = z.object({ receivableId: z.uuid(), reason: reasonSchema });

/** Itemized open items: by type and by issue date (the period calendar). */
export const listOpenItemsSchema = z
  .object({
    typeId: z.uuid().optional(),
    from: isoDateSchema.optional(),
    to: isoDateSchema.optional(),
    clientId: z.uuid().optional(),
    department: z.enum(["servicing", "projects", "installation", "other"]).optional(),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    path: ["to"],
    message: "errors.periodOrder",
  });

/** A new due date asked for on an unpaid item (CRM revision 2 PR H, ADR-085). */
export const requestDeferralSchema = z.object({
  kind: z.enum(["statement", "receivable"]),
  id: z.uuid(),
  toDue: isoDateSchema,
  reason: z.string().trim().min(1).max(1000),
  /** The client's request (a letter or a scan), uploaded as a billing file. */
  fileIds: z.array(z.uuid()).max(1).default([]),
});

export const decideDeferralSchema = z
  .object({
    id: z.uuid(),
    version: z.number().int().min(1),
    decision: z.enum(["approved", "rejected"]),
    note: z
      .string()
      .trim()
      .max(1000)
      .nullish()
      .transform((v) => v || null),
  })
  // A refusal says why.
  .refine((v) => v.decision === "approved" || v.note !== null, {
    path: ["note"],
    message: "errors.required",
  });

export const listDeferralsSchema = z.object({
  clientId: z.uuid().optional(),
  status: z.enum(["requested", "approved", "rejected"]).optional(),
});

/** Debtor reminders (CRM revision 2 PR H2, ADR-086): one client or up to 300 at once. */
export const sendDebtorRemindersSchema = z.object({
  clientIds: z.array(z.uuid()).min(1).max(300),
  templateId: z.uuid(),
  channel: z.enum(["sms", "email", "both"]),
});
