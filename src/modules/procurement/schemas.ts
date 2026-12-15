import { z } from "zod";

import { normalizeIdno } from "@/platform/idno";

import { REQUEST_STATUSES } from "./engine/receipt";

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
