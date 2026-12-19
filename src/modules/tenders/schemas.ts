import { z } from "zod";

import { baniSchema } from "@/platform/money";

import {
  DECLINE_REASONS,
  MAX_KEYWORD,
  MAX_LOOKBACK_DAYS,
  MAX_NOTE,
  MAX_PLATFORM,
  MAX_PLATFORMS,
  PARTICIPATION_STATUSES,
  RULE_KINDS,
  TENDER_TABS,
} from "./engine/tenders";

/** Zod schemas for the tenders module's inputs (docs/API.md, ADR-095). */

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

const version = z.number().int().min(1);

export const tenderIdSchema = z.object({ id: z.uuid() });

export const listTendersSchema = z.object({
  tab: z.enum(TENDER_TABS).default("suggestions"),
  q: optText(200),
  limit: z.number().int().min(1).max(500).default(200),
});

export const decideTenderSchema = z.discriminatedUnion("decision", [
  z.object({
    id: z.uuid(),
    version,
    decision: z.literal("participate"),
    note: optText(MAX_NOTE),
  }),
  z.object({
    id: z.uuid(),
    version,
    decision: z.literal("declined"),
    reason: z.enum(DECLINE_REASONS),
    note: optText(MAX_NOTE),
  }),
  z.object({ id: z.uuid(), version, decision: z.literal("suggested") }),
]);

export const saveParticipationSchema = z
  .object({
    id: z.uuid(),
    version,
    status: z.enum(PARTICIPATION_STATUSES),
    leadUserId: z.uuid().nullish(),
    platform: optText(MAX_PLATFORM),
    guaranteeBani: baniSchema.nullish(),
    guaranteeBank: optText(200),
    guaranteeDueOn: z.iso.date().nullish(),
    /** The day the bid went in (the form), or an exact time. */
    submittedAt: z.union([z.iso.date(), z.iso.datetime({ offset: true })]).nullish(),
    notes: optText(MAX_NOTE),
    questions: optText(MAX_NOTE),
    lots: z
      .array(
        z.object({
          lotId: z.string().min(1).max(100),
          priceBani: baniSchema.nullish(),
          vatIncluded: z.boolean().default(false),
        }),
      )
      .max(200)
      .default([]),
  })
  .refine((v) => v.status === "preparing" || v.status === "withdrawn" || !!v.submittedAt, {
    path: ["submittedAt"],
    message: "errors.tenderSubmittedAt",
  });

export const addRuleSchema = z
  .object({ kind: z.enum(RULE_KINDS), value: z.string().trim().min(2).max(MAX_KEYWORD) })
  .refine((v) => v.kind !== "cpv" || /^[0-9]{8}(-[0-9])?$/.test(v.value), {
    path: ["value"],
    message: "errors.tenderRuleCpv",
  });

export const setRuleActiveSchema = z.object({ id: z.uuid(), active: z.boolean() });

export const updateTenderSettingsSchema = z.object({
  version,
  lookbackDays: z.number().int().min(1).max(MAX_LOOKBACK_DAYS),
  /** A list, or one per line (the settings form). */
  platforms: z.preprocess(
    (v) =>
      typeof v === "string"
        ? v
            .split(/\r?\n/)
            .map((x) => x.trim())
            .filter(Boolean)
        : v,
    z
      .array(z.string().trim().min(1).max(MAX_PLATFORM))
      .min(1)
      .max(MAX_PLATFORMS)
      .transform((list) => [...new Set(list)]),
  ),
});
