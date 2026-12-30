import { z } from "zod";

import { addDays, type IsoDate } from "@/platform/dates";
import { baniSchema, lineWithinLimit } from "@/platform/money/schema";

/** Input schemas of the servicing module, shared by services, actions and forms. */

export const IDLE_REASONS = [
  "awaiting_parts",
  "breakdown",
  "client_request",
  "inspection",
  "modernisation",
  "other",
  "power_outage",
] as const;
export const LOG_KINDS = [
  "document",
  "emergency_call",
  "false_call",
  "inspection",
  "maintenance_visit",
  "note",
  "repair",
  "rescue",
  "ups_discharge",
] as const;

/** The most rows an office queue returns; the page says so when it is full. */
export const QUEUE_LIMIT = 200;

const isoDate = z.iso.date();
const note = z.string().trim().max(2000).nullish();
const reason = z.string().trim().min(3).max(500);
const bani = baniSchema;

const idleFields = z.object({
  from: isoDate,
  /** Return-to-service day (exclusive); null while still idle. */
  until: isoDate.nullish(),
  reason: z.enum(IDLE_REASONS),
  /** Exclude from billing; left out, the service takes it from the reason's kind (reason-kind.ts). */
  affectsFee: z.boolean().optional(),
  note,
});
const untilAfterFrom = (v: { from: string; until?: string | null }) => !v.until || v.until > v.from;

export const recordIdlePeriodSchema = idleFields
  .extend({ elevatorId: z.uuid() })
  .refine(untilAfterFrom, { path: ["until"], message: "errors.until_before_from" });

/** Back in service: the first working day (the period's end, exclusive), and an optional note for the audit trail. */
export const endIdlePeriodSchema = z.object({
  idlePeriodId: z.uuid(),
  returnedOn: isoDate,
  note: z.string().trim().max(500).nullish(),
});
export const confirmIdlePeriodSchema = z.object({ idlePeriodId: z.uuid() });
/**
 * The Head of Servicing's "Exclude from billing" switch on a stop (CRM
 * revision 1, remark 6, ADR-074): `excluded` true takes the stopped days off
 * the fee (stored as `affects_fee`).
 */
export const setIdleBillingExclusionSchema = z.object({
  idlePeriodId: z.uuid(),
  excluded: z.boolean(),
});
export const noteIdlePeriodSchema = z.object({
  idlePeriodId: z.uuid(),
  note: z.string().trim().min(1).max(2000),
});
export const rejectIdlePeriodSchema = z.object({ idlePeriodId: z.uuid(), reason });
export const replaceIdlePeriodSchema = z.object({
  idlePeriodId: z.uuid(),
  reason,
  replacement: idleFields.refine(untilAfterFrom, {
    path: ["until"],
    message: "errors.until_before_from",
  }),
});

export const recordSparePartSchema = z
  .object({
    elevatorId: z.uuid(),
    installedOn: isoDate,
    partName: z.string().trim().min(1).max(200),
    partCode: z.string().trim().max(60).nullish(),
    /** Up to 3 decimals, as text (no floats). */
    quantity: z
      .string()
      .regex(/^[0-9]{1,9}(\.[0-9]{1,3})?$/, "errors.quantity")
      .refine((q) => Number(q) > 0, "errors.quantity"),
    unit: z.string().trim().min(1).max(10).default("buc"),
    unitPriceBani: bani.nullish(),
    billable: z.boolean().default(true),
  })
  .refine((v) => v.unitPriceBani == null || lineWithinLimit(v.quantity, v.unitPriceBani), {
    path: ["unitPriceBani"],
    message: "errors.lineTooLarge",
  });
export const approveSparePartSchema = z.object({
  sparePartId: z.uuid(),
  /** Sets or corrects the price on approval; may stay empty for the accountant (ADR-074). */
  unitPriceBani: bani.nullish(),
  /** Also ask procurement to buy it (M4 phase 6; on by default). */
  orderThroughProcurement: z.boolean().default(true),
  /** Who buys it: a holder of procurement.manage (CRM revision 1, remark 2). */
  assigneeId: z.uuid().nullish(),
  /** A link to the item, such as a shop page. */
  referenceUrl: z.preprocess(
    (v) => (typeof v === "string" ? v.trim() || null : v),
    z
      .url({ protocol: /^https?$/, error: "errors.url" })
      // Stored as the browser reads it (scheme lowercased), so the database check holds.
      .transform((v) => new URL(v).href)
      .refine((v) => v.length <= 500 && !new URL(v).username, { message: "errors.url" })
      .nullish(),
  ),
  /** Extra photos or files the approver uploaded for the order (their own servicing uploads). */
  fileIds: z.array(z.uuid()).max(10).default([]),
});
/** The accountant's price for a part approved without one (CRM revision 1, remark 2). */
export const priceSparePartSchema = z.object({ sparePartId: z.uuid(), unitPriceBani: bani });
export const sparePartIdSchema = z.object({ sparePartId: z.uuid() });
export const linkProcurementSchema = z.object({
  sparePartId: z.uuid(),
  requestId: z.uuid(),
});
export const rejectSparePartSchema = z.object({ sparePartId: z.uuid(), reason });

/** Bot v2 (ADR-091): the office takes back a Telegram note written into the history at once. */
export const removeServiceLogEntrySchema = z.object({
  entryId: z.uuid(),
  /** The lift the caller believes the entry is on: another lift's entry is not found. */
  elevatorId: z.uuid(),
  reason: z.string().trim().min(1).max(500),
});

/** Bot v2: a Telegram note's photos follow it into the history once the office confirms it. */
export const attachLogFilesSchema = z.object({ entryId: z.uuid(), elevatorId: z.uuid() });

export const addServiceLogEntrySchema = z.object({
  elevatorId: z.uuid(),
  kind: z.enum(LOG_KINDS),
  occurredAt: z.iso.datetime({ offset: true }),
  body: z.string().trim().max(5000).nullish(),
  idlePeriodId: z.uuid().nullish(),
  sparePartChargeId: z.uuid().nullish(),
  /** Photos, videos and PDFs uploaded for this visit (documents beginUpload), in order. */
  fileIds: z
    .array(z.uuid())
    .max(20)
    .refine((ids) => new Set(ids).size === ids.length, { message: "duplicate" })
    .default([]),
});

/** A full UPS discharge (ADR-118), done today or on a past day. */
export const recordUpsDischargeSchema = z.object({
  elevatorId: z.uuid(),
  doneOn: isoDate,
  note,
});

export const billingInputsSchema = z.object({
  month: z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/),
  elevatorIds: z.array(z.uuid()).max(5000),
});

export const elevatorHistorySchema = z.object({
  elevatorId: z.uuid(),
  cursor: z.string().max(200).nullish(),
  limit: z.number().int().min(1).max(100).default(20),
});

/** Assign or unassign one person on up to 200 elevators (M5, servicing.assignment.write). */
export const assignmentChangeSchema = z.strictObject({
  userId: z.uuid(),
  elevatorIds: z.array(z.uuid()).min(1).max(200),
});

/**
 * The latest day a stop can end on (Max 2026-12-14, never in the future):
 * today, or the day after it started when it started today (the end is
 * exclusive, so a same-day stop ends tomorrow).
 */
export function latestReturnDay(from: string, today: IsoDate): IsoDate {
  return from >= today ? addDays(from, 1) : today;
}
