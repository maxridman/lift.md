import { z } from "zod";

import { baniSchema } from "@/platform/money/schema";

import { isValidIban, normalizeIban, normalizeIdno } from "./engine/identifiers";
import { insideMoldova } from "./engine/location";

/**
 * Input schemas for the register (docs/DATABASE.md section 3), shared by the
 * services (the boundary) and the forms. Pure Zod: safe in client code.
 * Custom messages are next-intl keys (`errors.*`). Empty strings from forms
 * become null. An IDNO check-digit mismatch is a warning (OQ-07), so it is
 * reported by the service, not refused here.
 */
const isoDate = z.iso.date();
const empty = z.literal("").transform(() => null);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .or(empty)
    .transform((v) => v || null);

const phone = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s()-]/g, ""))
  .pipe(z.string().regex(/^\+?[0-9]{6,15}$/, "errors.phone"));
const optionalPhone = phone
  .nullable()
  .optional()
  .or(empty)
  .transform((v) => v ?? null);
const optionalEmail = z
  .email("errors.email")
  .trim()
  .max(320)
  .nullable()
  .optional()
  .or(empty)
  .transform((v) => v ?? null);

export const idnoSchema = z
  .string()
  .transform(normalizeIdno)
  .pipe(z.string().regex(/^[0-9]{13}$/, "errors.idno"));
export const ibanSchema = z.string().transform(normalizeIban).refine(isValidIban, "errors.iban");

const clientFields = {
  legalName: z.string().trim().min(1).max(300),
  shortName: optionalText(120),
  legalForm: optionalText(20),
  idno: idnoSchema
    .nullable()
    .optional()
    .or(empty)
    .transform((v) => v ?? null),
  vatPayerCode: optionalText(20),
  legalAddress: z.string().trim().min(1).max(500),
  email: optionalEmail,
  phone: optionalPhone,
  documentLocale: z.enum(["ro", "ru"]).default("ro"),
  externalRef: optionalText(64),
  notes: optionalText(2000),
};
export const createClientSchema = z.object(clientFields);
/**
 * The New Client form: a client plus, when picked from the state register,
 * its administrator, saved as a contact with the position "Administrator".
 */
export const createClientFormSchema = createClientSchema.extend({
  administrator: optionalText(200),
});
export const updateClientSchema = z.object({
  clientId: z.uuid(),
  ...clientFields,
  /** Optimistic check: the client's `updatedAt` the user saw; a later change refuses the edit. */
  expectedUpdatedAt: z.iso.datetime({ offset: true }).optional(),
});
/** Fields "Update from register" may copy from the state register (ADR-062). */
export const REGISTER_FIELDS = ["legalName", "legalForm", "legalAddress"] as const;
export type RegisterField = (typeof REGISTER_FIELDS)[number];
export const updateFromRegisterSchema = z.object({
  clientId: z.uuid(),
  expectedUpdatedAt: z.iso.datetime({ offset: true }),
  /** The register snapshot date the page showed; a newer register copy refuses the update. */
  registerSnapshotDate: z.iso.date().nullable(),
  fields: z.array(z.enum(REGISTER_FIELDS)).min(1).max(REGISTER_FIELDS.length),
});
export const archiveSchema = z.object({ id: z.uuid(), reason: z.string().trim().min(5).max(500) });

export const addBankAccountSchema = z.object({
  clientId: z.uuid(),
  iban: ibanSchema,
  bankBic: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{8}([A-Z0-9]{3})?$/, "errors.bic")
    .nullable()
    .optional()
    .or(empty)
    .transform((v) => v ?? null),
  isPrimary: z.boolean().default(false),
});
export const bankAccountIdSchema = z.object({ bankAccountId: z.uuid() });

const contactFields = {
  fullName: z.string().trim().min(2).max(200),
  position: optionalText(120),
  phone: optionalPhone,
  email: optionalEmail,
  receivesDocuments: z.boolean().default(false),
};
export const addContactSchema = z.object({ clientId: z.uuid(), ...contactFields });
export const updateContactSchema = z.object({ contactId: z.uuid(), ...contactFields });
export const contactIdSchema = z.object({ contactId: z.uuid() });

export const BUILDING_TYPES = ["residential", "commercial"] as const;
const buildingFields = {
  name: optionalText(200),
  addressLine: z.string().trim().min(1).max(300),
  locality: z.string().trim().min(1).max(120).default("Chișinău"),
  district: optionalText(120),
};
export const createBuildingSchema = z.object({
  clientId: z.uuid(),
  type: z.enum(BUILDING_TYPES),
  externalRef: optionalText(64),
  ...buildingFields,
});
export const updateBuildingSchema = z.object({ buildingId: z.uuid(), ...buildingFields });
/**
 * A new client and its first building in one step (Sales > Qualify, Max
 * 2026-12-14): the New Client form plus the building's own fields.
 */
export const createClientWithBuildingSchema = createClientFormSchema.extend({
  type: z.enum(BUILDING_TYPES),
  ...buildingFields,
});

export const setBuildingTypeSchema = z.object({
  buildingId: z.uuid(),
  type: z.enum(BUILDING_TYPES),
  reason: z.string().trim().min(5).max(500),
});

export const EQUIPMENT_KINDS = [
  "passenger_elevator",
  "freight_elevator",
  "escalator",
  "lifting_platform",
  "other",
  "travelator",
] as const;
const elevatorFields = {
  kind: z.enum(EQUIPMENT_KINDS).default("passenger_elevator"),
  entrance: optionalText(60),
  registrationNo: optionalText(60),
  manufacturer: optionalText(120),
  model: optionalText(120),
  serialNo: optionalText(120),
  capacityKg: z.number().int().positive().max(100_000).nullable().default(null),
  stops: z.number().int().positive().max(200).nullable().default(null),
  commissionedOn: isoDate.nullable().default(null),
};
export const createElevatorSchema = z.object({
  buildingId: z.uuid(),
  externalRef: optionalText(64),
  ...elevatorFields,
});
/** Filling in a missing serial number, in any format ("usually 6 digits", Max). */
export const addElevatorSerialSchema = z.object({
  elevatorId: z.uuid(),
  serialNo: z.string().trim().min(1).max(120),
});
/** The emergency link to the dispatcher and the UPS (ADR-118); "unknown" until someone has looked. */
export const LINK_UPS_STATES = ["yes", "no", "unknown"] as const;
export const DISPATCHER_LINK_TYPES = ["gsm", "phone_cable"] as const;
export const setElevatorLinkUpsSchema = z.object({
  elevatorId: z.uuid(),
  dispatcherLink: z.enum(LINK_UPS_STATES),
  /** Read only with a link; "unknown" when nobody knows the type yet. */
  dispatcherLinkType: z.enum([...DISPATCHER_LINK_TYPES, "unknown"]).default("unknown"),
  ups: z.enum(LINK_UPS_STATES),
});
export const updateElevatorSchema = z.object({
  elevatorId: z.uuid(),
  status: z.enum(["active", "decommissioned"]),
  ...elevatorFields,
  /** The serial number the form opened with: left as it was, it never overwrites a newer one. */
  serialNoWas: optionalText(120).optional(),
});

export const IDLE_FEE_POLICIES = [
  "pro_rata_calendar_days",
  "fixed_per_idle_day",
  "waive_if_idle_at_least",
  "no_adjustment",
] as const;
export { baniSchema };

const idlePolicySchema = z.discriminatedUnion("idleFeePolicy", [
  z.object({ idleFeePolicy: z.literal("pro_rata_calendar_days") }),
  z.object({ idleFeePolicy: z.literal("no_adjustment") }),
  z.object({
    idleFeePolicy: z.literal("fixed_per_idle_day"),
    idleFeeParams: z.object({ perDayBani: baniSchema }),
  }),
  z.object({
    idleFeePolicy: z.literal("waive_if_idle_at_least"),
    idleFeeParams: z.object({ thresholdDays: z.number().int().min(1).max(31) }),
  }),
]);

const contractFields = z.object({
  number: z.string().trim().min(1).max(60),
  signedOn: isoDate,
  paymentTermsDays: z.number().int().min(0).max(180).default(15),
});
export const createContractSchema = z
  .object({
    clientId: z.uuid(),
    kind: z.enum(["servicing", "installation", "supply"]).default("servicing"),
    validFrom: isoDate,
    /** Last valid day, inclusive; null = open-ended. */
    validUntil: isoDate.nullable().default(null),
  })
  .extend(contractFields.shape)
  .and(idlePolicySchema)
  .refine((c) => c.validUntil === null || c.validUntil >= c.validFrom, {
    path: ["validUntil"],
    message: "errors.until_before_from",
  });
export const updateContractSchema = z
  .object({ contractId: z.uuid() })
  .extend(contractFields.shape)
  .and(idlePolicySchema);

export const setContractNumberSchema = z.object({
  contractId: z.uuid(),
  number: contractFields.shape.number,
});

export const attachElevatorSchema = z
  .object({
    contractId: z.uuid(),
    elevatorId: z.uuid(),
    coverageFrom: isoDate,
    coverageUntil: isoDate.nullable().default(null),
  })
  .refine((c) => c.coverageUntil === null || c.coverageUntil >= c.coverageFrom, {
    path: ["coverageUntil"],
    message: "errors.until_before_from",
  });
export const cancelUnitSchema = z.object({
  contractUnitId: z.uuid(),
  reason: z.string().trim().min(5).max(500),
});
export const endCoverageSchema = z.object({ contractUnitId: z.uuid(), lastDay: isoDate });
export const setMonthlyFeeSchema = z.object({
  contractUnitId: z.uuid(),
  /** First month the fee applies, "YYYY-MM". */
  fromMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  monthlyFeeBani: baniSchema,
  /** Kept in the audit row when the caller asks for one (billing, ADR-104). */
  reason: z.string().trim().min(5).max(500).optional(),
});
/** Which contracts hold an elevator on `from` or later (ADR-114). */
export const elevatorCoverageSchema = z.object({ elevatorId: z.uuid(), from: isoDate });
/** How often a contract gets a statement of works (ADR-113). */
export const STATEMENT_CYCLES = ["month", "quarter"] as const;
export const setStatementCycleSchema = z.object({
  contractId: z.uuid(),
  cycle: z.enum(STATEMENT_CYCLES),
  /** The first month of the calendar quarter it applies from, "YYYY-MM". */
  fromMonth: z.string().regex(/^\d{4}-(01|04|07|10)$/),
});
export const terminateContractSchema = z.object({
  contractId: z.uuid(),
  lastDay: isoDate,
  reason: z.string().trim().min(5).max(500),
});

export const listQuerySchema = z.object({
  q: z.string().trim().max(200).default(""),
  cursor: z.string().max(500).nullable().default(null),
  limit: z
    .number()
    .int()
    .min(1)
    .default(50)
    .transform((n) => Math.min(n, 200)),
});

/** Billing's read of the register for one month (M2 phase 6). */
export const billableUnitsSchema = z.object({
  month: z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/),
  /** Only these contracts (a refresh after a change); omitted = all. */
  contractIds: z.array(z.uuid()).max(5000).optional(),
});

/**
 * Building pins (ADR-071). A pin is set on a building, either named directly
 * (the map) or through one of its lifts (the elevator pages). Points outside
 * Moldova are refused: almost always swapped or mistyped coordinates.
 */
export const LOCATION_SOURCES = ["geocoded", "manual", "field", "import"] as const;
export const LOCATION_PRECISIONS = ["exact", "house", "street", "locality"] as const;

const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const locationTarget = {
  buildingId: z.uuid().optional(),
  elevatorId: z.uuid().optional(),
};
const oneTarget = (v: { buildingId?: string | undefined; elevatorId?: string | undefined }) =>
  (v.buildingId === undefined) !== (v.elevatorId === undefined);

export const setLocationSchema = z
  .object({
    ...locationTarget,
    lat: latitude,
    lon: longitude,
    /** `field`: the phone's own position on site; `manual`: placed on a map. */
    source: z.enum(["manual", "field"]),
    accuracyM: z.number().int().min(0).max(100_000).optional(),
  })
  .refine(oneTarget, { path: ["buildingId"], message: "errors.location_target" })
  .refine((v) => insideMoldova(v.lat, v.lon), { path: ["lat"], message: "errors.outside_moldova" });

export const locationTargetSchema = z
  .object(locationTarget)
  .refine(oneTarget, { path: ["buildingId"], message: "errors.location_target" });
