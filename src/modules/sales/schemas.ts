import { z } from "zod";

import { baniSchema, lineWithinLimit } from "@/platform/money";

import { DUE_KINDS, DUE_STAGES } from "./engine/milestones";
import { OPEN_STAGES, OPPORTUNITY_SOURCES, OPPORTUNITY_STAGES } from "./engine/pipeline";

/** Zod schemas for the sales module's inputs (docs/API.md, ADR-059). */

const empty = z.literal("").transform(() => null);
/** Optional text: empty means none. */
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));
const reason = z.string().trim().min(3).max(500);
const optPhone = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s()-]/g, ""))
  .pipe(z.string().regex(/^\+?[0-9]{6,15}$/, "errors.phone"))
  .nullish()
  .or(empty)
  .transform((v) => v ?? null);
const optEmail = z
  .email("errors.email")
  .trim()
  .max(254)
  .nullish()
  .or(empty)
  .transform((v) => v ?? null);
const optBani = baniSchema
  .nullish()
  .or(empty)
  .transform((v) => v ?? null);

export const opportunityStageSchema = z.enum(OPPORTUNITY_STAGES);
export const openStageSchema = z.enum(OPEN_STAGES);
export const opportunitySourceSchema = z.enum(OPPORTUNITY_SOURCES);

const leadFields = {
  title: z.string().trim().min(1).max(200),
  prospectName: optText(200),
  prospectPhone: optPhone,
  prospectEmail: optEmail,
  source: opportunitySourceSchema.default("other"),
  ownerId: z.uuid().nullish(),
  estimatedBani: optBani,
  notes: optText(5000),
};

/** A client goes with one of its buildings. */
const clientPair = (v: { clientId?: string | null; buildingId?: string | null }) =>
  !v.clientId === !v.buildingId;
/** A lead names either a prospect or a client. */
const someone = (v: { clientId?: string | null; prospectName?: string | null }) =>
  Boolean(v.clientId || v.prospectName);

export const createLeadSchema = z
  .object({ ...leadFields, clientId: z.uuid().nullish(), buildingId: z.uuid().nullish() })
  .refine(clientPair, { path: ["buildingId"], message: "errors.required" })
  .refine(someone, { path: ["prospectName"], message: "errors.applicantOrSite" });

export const updateOpportunitySchema = z
  .object({
    id: z.uuid(),
    version: z.number().int().min(1),
    ...leadFields,
    clientId: z.uuid().nullish(),
    buildingId: z.uuid().nullish(),
  })
  .refine(clientPair, { path: ["buildingId"], message: "errors.required" })
  .refine(someone, { path: ["prospectName"], message: "errors.applicantOrSite" });

export const qualifyOpportunitySchema = z.object({
  id: z.uuid(),
  version: z.number().int().min(1),
  clientId: z.uuid(),
  buildingId: z.uuid(),
});

export const moveOpportunitySchema = z.object({
  id: z.uuid(),
  /** The column the person saw it in. */
  from: opportunityStageSchema,
  stage: opportunityStageSchema,
  position: z.number().int().min(0).max(10_000),
});

export const markLostSchema = z.object({ id: z.uuid(), reason });
export const reopenOpportunitySchema = z.object({ id: z.uuid(), reason });

export const boardSchema = z.object({
  ownerId: z.uuid().optional(),
  q: z.string().trim().max(100).optional(),
  /** Won and lost cards stay on the board this many days. */
  closedDays: z.number().int().min(1).max(365).default(90),
});

export const opportunityIdSchema = z.object({ id: z.uuid() });
export const opportunityHistorySchema = z.object({
  id: z.uuid(),
  before: z.number().int().positive().optional(),
  limit: z.number().int().min(1).max(200).default(100),
});
export const clientOpportunitiesSchema = z.object({ clientId: z.uuid() });

/* Vendor specifications and files (M6 phase 2). */

const fileIds = z.array(z.uuid()).min(1).max(20);

export const requestSpecSchema = z.object({
  opportunityId: z.uuid(),
  vendorName: z.string().trim().min(1).max(200),
  requirements: z.string().trim().min(1).max(5000),
  neededBy: z.iso.date().nullish().or(empty),
});
export const cancelSpecSchema = z.object({ id: z.uuid(), reason });
export const receiveSpecSchema = z.object({ id: z.uuid(), fileIds });
export const attachSalesFilesSchema = z.object({ opportunityId: z.uuid(), fileIds });

/* Forms (M6 phase 3): a site is "clientId:buildingId" from the building picker. */

const site = z.string().regex(/^[0-9a-f-]{36}:[0-9a-f-]{36}$/i, "errors.required");
const optSite = site.nullish().or(empty);

const leadFormFields = {
  title: leadFields.title,
  site: optSite,
  prospectName: leadFields.prospectName,
  prospectPhone: leadFields.prospectPhone,
  prospectEmail: leadFields.prospectEmail,
  source: leadFields.source,
  ownerId: leadFields.ownerId,
  estimatedBani: leadFields.estimatedBani,
  notes: leadFields.notes,
};
const someoneOrSite = (v: { site?: string | null; prospectName?: string | null }) =>
  Boolean(v.site || v.prospectName);

export const createLeadFormSchema = z
  .object(leadFormFields)
  .refine(someoneOrSite, { path: ["prospectName"], message: "errors.applicantOrSite" });

export const updateOpportunityFormSchema = z
  .object({ id: z.uuid(), version: z.number().int().min(1), ...leadFormFields })
  .refine(someoneOrSite, { path: ["prospectName"], message: "errors.applicantOrSite" });

export const qualifyOpportunityFormSchema = z.object({
  id: z.uuid(),
  version: z.number().int().min(1),
  site,
});

/** Splits the picker's "clientId:buildingId" (or nothing) into the service's two ids. */
export function siteIds(value: string | null | undefined): {
  clientId: string | null;
  buildingId: string | null;
} {
  if (!value) return { clientId: null, buildingId: null };
  const [clientId, buildingId] = value.split(":") as [string, string];
  return { clientId, buildingId };
}

/** A form's values without its `site`, with the client and building it names. */
export function fromSiteForm<T extends { site?: string | null }>(
  form: T,
): Omit<T, "site"> & { clientId: string | null; buildingId: string | null } {
  const { site: value, ...rest } = form;
  return { ...rest, ...siteIds(value) };
}

/* Offers and approval (M6 phase 4). */

export const offerLineSchema = z
  .object({
    description: z.string().trim().min(1).max(500),
    /** Up to 3 decimals, as text (no floats). */
    quantity: z
      .string()
      .trim()
      .regex(/^[0-9]{1,9}(\.[0-9]{1,3})?$/, "errors.quantity")
      .refine((q) => Number(q) > 0, "errors.quantity"),
    unit: z.string().trim().min(1).max(20),
    unitPriceBani: baniSchema,
  })
  .refine((v) => lineWithinLimit(v.quantity, v.unitPriceBani), {
    path: ["unitPriceBani"],
    message: "errors.lineTooLarge",
  });
export const MAX_OFFER_LINES = 100;
export const MAX_MILESTONES = 12;

export const draftOfferSchema = z.object({ opportunityId: z.uuid() });
export const updateOfferDraftSchema = z.object({
  id: z.uuid(),
  revision: z.number().int().min(1),
  validUntil: z.iso.date().nullish().or(empty),
  notes: optText(5000),
  lines: z.array(offerLineSchema).max(MAX_OFFER_LINES),
});
export const submitOfferSchema = z.object({ id: z.uuid(), revision: z.number().int().min(1) });

const positiveBani = baniSchema.refine((v) => v > 0n, "errors.positive");
export const milestoneSchema = z.object({
  label: z.string().trim().min(1).max(200),
  amountBani: positiveBani,
  dueKind: z.enum(DUE_KINDS),
  dueStage: z.enum(DUE_STAGES).nullish().or(empty),
  dueOn: z.iso.date().nullish().or(empty),
});
export const approveOfferSchema = z.object({
  id: z.uuid(),
  milestones: z.array(milestoneSchema).min(1).max(MAX_MILESTONES),
  note: optText(1000),
});
export const returnOfferSchema = z.object({
  id: z.uuid(),
  note: z.string().trim().min(3).max(1000),
});
export const offerIdSchema = z.object({ id: z.uuid() });
export const opportunityOffersSchema = z.object({ opportunityId: z.uuid() });

// Contracts (M6 phase 7): Legal registers an approved offer's contract.
export const REGISTERED_KINDS = ["installation", "supply"] as const;
export const registerContractSchema = z.object({
  id: z.uuid(),
  kind: z.enum(REGISTERED_KINDS).default("installation"),
  number: z.string().trim().min(1).max(60),
  signedOn: z.iso.date(),
  paymentTermsDays: z.coerce.number().int().min(0).max(180).default(15),
});
// Changing payment milestones (M8 phase 2, sales.milestone.write): label, amount and,
// for a dated milestone, its date; only milestones not yet due or invoiced, with a reason.
// The due kind and stage stay as offered: a changed trigger could skip one already passed.
export const updateMilestonesSchema = z.object({
  contractId: z.uuid(),
  reason: z.string().trim().min(3).max(500),
  milestones: z
    .array(
      z.object({
        id: z.uuid(),
        version: z.coerce.number().int().min(1),
        label: z.string().trim().min(1).max(200),
        amountBani: positiveBani,
        dueOn: z.iso.date().nullish().or(empty),
      }),
    )
    .min(1)
    .max(MAX_MILESTONES)
    .refine((ms) => new Set(ms.map((m) => m.id)).size === ms.length, {
      message: "duplicate milestone",
    }),
});
export const listContractsSchema = z.object({
  status: z.enum(["awaiting_registration", "registered", "cancelled"]).optional(),
});
