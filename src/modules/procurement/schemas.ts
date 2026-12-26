import { z } from "zod";

import { normalizeIdno } from "@/platform/idno";

import {
  baniSchema,
  lineWithinLimit,
  MAX_LINE_BANI,
  parseMoney,
  parseRateE6,
  toBani,
} from "@/platform/money";

import {
  CONDITIONS,
  CURRENCIES,
  ORIGINS,
  RATE_KINDS,
  SUPPLY_TYPES,
  VAT_MODES,
} from "./engine/landed-cost";
import { REQUEST_STATUSES } from "./engine/receipt";
import { SAFETY_KINDS } from "./engine/safety";
import { MAX_ANSWER } from "./engine/supplier-answer";

/** Zod schemas for the procurement module's inputs (docs/API.md, ADR-058). */

const isoDate = z.iso.date();
/** Optional text: empty means none. */
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));
const version = z.number().int().min(1);
const reason = z.string().trim().min(3).max(500);

/** Up to 9 digits and 3 decimals, as numeric(12,3) stores it. */
const quantityText = z
  .string()
  .trim()
  .regex(/^[0-9]{1,9}(\.[0-9]{1,3})?$/, "errors.quantity");
export const quantitySchema = quantityText.refine((q) => Number(q) > 0, "errors.quantity");

const optIdno = z
  .string()
  .nullish()
  .transform((v) => (v ? normalizeIdno(v) : null))
  .pipe(
    z
      .string()
      .regex(/^[0-9]{13}$/, "errors.idno")
      .nullable(),
  );

export const requestStatusSchema = z.enum(REQUEST_STATUSES);

const supplierFields = {
  name: z.string().trim().min(1).max(200),
  idno: optIdno,
  phone: optText(40),
  email: z
    .string()
    .trim()
    .nullish()
    .transform((v) => (v ? v : null))
    .pipe(z.email().max(254).nullable()),
  note: optText(2000),
};

export const createSupplierSchema = z.object(supplierFields);
export const updateSupplierSchema = z.object({ id: z.uuid(), version, ...supplierFields });
export const supplierIdSchema = z.object({ id: z.uuid() });
export const listSuppliersSchema = z.object({
  q: z.string().trim().max(100).optional(),
  includeArchived: z.boolean().default(false),
  limit: z.number().int().min(1).max(500).default(200),
});

export const requestLineSchema = z.object({
  name: z.string().trim().min(1).max(200),
  code: optText(100),
  quantity: quantitySchema,
  unit: z.string().trim().min(1).max(20).default("buc"),
});

const requestFields = {
  note: optText(2000),
  /** Who buys it (CRM revision 2 PR G): a holder of procurement.manage; they get a task. */
  assigneeId: z.uuid().nullish(),
  neededBy: isoDate.nullish(),
  lines: z.array(requestLineSchema).min(1).max(50),
};

/**
 * A request by hand, or for a project stage. Requests from spare parts are
 * made by the worker from the servicing event (phase 6).
 */
export const createRequestSchema = z.discriminatedUnion("origin", [
  z.object({ origin: z.literal("manual"), ...requestFields }),
  z.object({
    origin: z.literal("project_stage"),
    projectId: z.uuid(),
    stage: z.enum(["configuration", "ordering", "procurement", "installation"]),
    ...requestFields,
  }),
]);

export const markOrderedSchema = z.object({
  id: z.uuid(),
  version,
  supplierId: z.uuid().nullish(),
  orderReference: optText(100),
  expectedOn: isoDate.nullish(),
});

const lineRef = { id: z.uuid(), version, lineId: z.uuid() };
/** What safety part an item is (ADR-106 step 1b); "none" says it isn't one. */
export const setSafetyKindSchema = z.object({ ...lineRef, kind: z.enum(SAFETY_KINDS) });
export const addCertificatesSchema = z.object({
  ...lineRef,
  fileIds: z
    .array(z.uuid())
    .min(1)
    .max(10)
    .refine((ids) => new Set(ids).size === ids.length, "errors.duplicate"),
});
export const removeCertificateSchema = z.object({ ...lineRef, fileId: z.uuid() });

export const receiveLinesSchema = z.object({
  id: z.uuid(),
  version,
  lines: z
    .array(z.object({ lineId: z.uuid(), quantity: quantityText }))
    .min(1)
    .max(50),
});

/** Names (or clears) who buys a request that is still open (CRM revision 2 PR G). */
export const setRequestBuyerSchema = z.object({
  id: z.uuid(),
  version,
  assigneeId: z.uuid().nullable(),
});

export const cancelRequestSchema = z.object({ id: z.uuid(), version, reason });
export const requestIdSchema = z.object({ id: z.uuid() });
export const listRequestsSchema = z.object({
  statuses: z.array(requestStatusSchema).max(5).optional(),
  projectId: z.uuid().optional(),
  elevatorId: z.uuid().optional(),
  /** Only requests for projects (Installation > Material Requests, PR G). */
  projectsOnly: z.boolean().optional(),
  /** Only orders expected before this day (late; the overview's link). */
  expectedBefore: isoDate.optional(),
  limit: z.number().int().min(1).max(500).default(200),
});

/* Quotes (ADR-106) */

const emptyToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);

/** "12,50" in a quote's own currency to 1250n; an amount already in hundredths stays as it is. */
const minorSchema = z.union([z.bigint(), z.string()]).transform((v, ctx) => {
  const minor = typeof v === "bigint" ? v : parseMoney(v);
  if (minor === null || minor < 0n || minor > MAX_LINE_BANI) {
    ctx.addIssue({ code: "custom", message: "errors.money" });
    return z.NEVER;
  }
  return minor;
});
const optMinor = z.preprocess(emptyToNull, minorSchema.nullish()).transform((v) => v ?? null);
const optBani = baniSchema
  .refine((v) => v <= MAX_LINE_BANI, "errors.lineTooLarge")
  .nullish()
  .transform((v) => v ?? null);

/** "12,5" % to 1250 basis points; a number is already basis points. */
const percentBpSchema = z.union([z.number(), z.string()]).transform((v, ctx) => {
  const match =
    typeof v === "string"
      ? /^([0-9]{1,3})(?:[.,]([0-9]{1,2}))?$/.exec(v.replace("%", "").trim())
      : null;
  const typed = match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : NaN;
  const bp = typeof v === "number" ? v : typed;
  if (!Number.isInteger(bp) || bp < 0 || bp > 10_000) {
    ctx.addIssue({ code: "custom", message: "errors.percent" });
    return z.NEVER;
  }
  return bp;
});

const tariffCodeSchema = z
  .string()
  .transform((v) => v.replace(/[\s.]/g, ""))
  .pipe(z.string().regex(/^[0-9]{4,9}$/, "errors.tariffCode"));
const originSchema = z
  .preprocess(emptyToNull, z.enum(ORIGINS).nullish())
  .transform((v) => v ?? null);

const quoteLineSchema = z.object({
  requestLineId: z.uuid(),
  /** Empty: this seller doesn't offer the item. */
  unitPrice: z
    .preprocess(emptyToNull, minorSchema.refine((v) => v > 0n, "errors.amountPositive").nullish())
    .transform((v) => v ?? null),
  quantity: quantitySchema,
  condition: z.enum(CONDITIONS).default("unknown"),
  tariffCode: z.preprocess(emptyToNull, tariffCodeSchema.nullish()).transform((v) => v ?? null),
  origin: originSchema,
  /** Typed duty; empty takes the rate from the settings. */
  duty: z.preprocess(emptyToNull, percentBpSchema.nullish()).transform((v) => v ?? null),
});

const quoteFields = z.object({
  supplierId: z.preprocess(emptyToNull, z.uuid().nullish()).transform((v) => v ?? null),
  sellerName: optText(200),
  supply: z.enum(SUPPLY_TYPES),
  vatMode: z.enum(VAT_MODES).default("included"),
  currency: z.enum(CURRENCIES),
  fxRate: z.preprocess(
    emptyToNull,
    z
      .string()
      .trim()
      .transform((v) => v.replace(",", "."))
      .refine((v) => {
        const e6 = parseRateE6(v);
        return e6 !== null && e6 <= 10_000_000_000n;
      }, "errors.fxRate")
      .nullish(),
  ),
  /** The exchange rate's day; not asked for in lei. */
  fxDate: isoDate.nullish(),
  link: z.preprocess(
    emptyToNull,
    z
      .url({ protocol: /^https?$/, normalize: true, error: "errors.url" })
      .max(500)
      // Runs even when the address is bad, so it must not throw.
      .refine((v) => {
        const url = URL.parse(v);
        return url !== null && !url.username && !url.password;
      }, "errors.url")
      .nullish(),
  ),
  toBorder: optMinor,
  insurance: optMinor,
  inlandBani: optBani,
  brokerBani: optBani,
  bankBani: optBani,
  deliveryDays: z.number().int().min(0).max(730).nullish(),
  validUntil: isoDate.nullish(),
  note: optText(2000),
  lines: z.array(quoteLineSchema).min(1).max(50),
});

type QuoteFields = z.output<typeof quoteFields>;

/** The rules that need more than one field. */
function checkQuote(quote: QuoteFields, ctx: z.RefinementCtx): void {
  const issue = (path: (string | number)[], message: string) =>
    ctx.addIssue({ code: "custom", path, message });
  if (!quote.supplierId === !quote.sellerName) issue(["sellerName"], "errors.quoteSeller");
  if (quote.currency !== "MDL" && !quote.fxDate) issue(["fxDate"], "errors.required");
  if (quote.lines.every((l) => l.unitPrice === null)) {
    issue(["lines", 0, "unitPrice"], "errors.required");
  }
  const rate = quote.currency === "MDL" ? 1_000_000n : parseRateE6(quote.fxRate ?? "");
  // Empty: the service takes the National Bank's rate and checks the amounts with it.
  if (rate === null) return;
  quote.lines.forEach((l, i) => {
    if (l.unitPrice !== null && !lineWithinLimit(l.quantity, toBani(l.unitPrice, rate))) {
      issue(["lines", i, "unitPrice"], "errors.lineTooLarge");
    }
  });
}

/**
 * A form keeps what was typed in a field it then hides (the tariff code after
 * switching to a Moldovan supplier). Such values don't apply, so they are
 * cleared before validation: an error on a hidden field could never be fixed.
 */
function clearing<S extends z.ZodType>(clear: (v: Record<string, unknown>) => object, schema: S) {
  return z.preprocess(
    (v) => (v && typeof v === "object" ? { ...v, ...clear(v as Record<string, unknown>) } : v),
    schema,
  ) as unknown as z.ZodType<z.output<S>, z.input<S>>;
}

const clearQuote = (v: Record<string, unknown>) => ({
  ...(v.currency === "MDL" ? { fxRate: null, fxDate: null } : {}),
  ...(v.supply === "domestic"
    ? {
        toBorder: null,
        insurance: null,
        brokerBani: null,
        bankBani: null,
        lines: Array.isArray(v.lines)
          ? v.lines.map((l: object) => ({ ...l, tariffCode: null, origin: null, duty: null }))
          : v.lines,
      }
    : { vatMode: "added" }),
});

export const createQuoteSchema = clearing(
  clearQuote,
  quoteFields.extend({ requestId: z.uuid() }).superRefine(checkQuote),
);
export const updateQuoteSchema = clearing(
  clearQuote,
  quoteFields.extend({ id: z.uuid(), version }).superRefine(checkQuote),
);
export const quoteVersionSchema = z.object({ id: z.uuid(), version });
export const chooseQuoteSchema = quoteVersionSchema.extend({ chosen: z.boolean() });

/** A dated import rate; saving the same kind, code, origin and day again corrects it. */
export const setImportRateSchema = clearing(
  // Only duty depends on the goods.
  (v) => (v.kind === "duty" ? {} : { tariffCode: null, origin: null }),
  z
    .object({
      kind: z.enum(RATE_KINDS),
      tariffCode: z.preprocess(emptyToNull, tariffCodeSchema.nullish()).transform((v) => v ?? null),
      origin: originSchema,
      rate: percentBpSchema,
      effectiveFrom: isoDate,
    })
    .superRefine((rate, ctx) => {
      if (rate.kind === "duty" && !rate.tariffCode) {
        ctx.addIssue({ code: "custom", path: ["tariffCode"], message: "errors.required" });
      }
    }),
);

export const setPaidAmountSchema = z.object({
  requestId: z.uuid(),
  paidBani: baniSchema.refine((v) => v > 0n, "errors.amountPositive"),
});

/** What a web search for a part is given; the person sees every field before sending (ADR-108). */
export const startPartSearchSchema = z.object({
  requestId: z.uuid(),
  lineId: z.uuid(),
  partName: z.string().trim().min(1).max(200),
  partNumber: z
    .string()
    .trim()
    .max(100)
    .regex(/^[\p{L}\p{N} ./\\_+*#:(),-]*$/u, "errors.partNumber")
    .nullish()
    .transform((v) => (v ? v : null)),
  make: optText(100),
  model: optText(100),
  note: optText(300),
  /** Search again although the same number was searched a few days ago. */
  again: z.boolean().default(false),
});
export const partSearchIdSchema = z.object({ id: z.uuid() });

/** A supplier's answer as a person pasted it (ADR-109). */
export const readAnswerSchema = z.object({
  requestId: z.uuid(),
  answer: z.string().trim().min(1).max(MAX_ANSWER),
});
export const supplierAnswerIdSchema = z.object({ id: z.uuid() });

/** The savings of one calendar year, in Chisinau. */
/** The year the CRM took its first orders. */
export const FIRST_SAVINGS_YEAR = 2026;
export const savingsSchema = z.object({
  year: z.number().int().min(FIRST_SAVINGS_YEAR).max(2100),
});
