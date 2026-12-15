import { z } from "zod";

import { TEAMS } from "./engine/roster";

/** Zod schemas for the roster module's inputs (docs/API.md, ADR-081). */

const note = z
  .string()
  .trim()
  .max(1000)
  .nullish()
  .transform((v) => (v ? v : null));

export const rosterWeekSchema = z.object({
  team: z.enum(TEAMS),
  /** Any day of the week to show; today when omitted. */
  week: z.iso.date().nullish(),
});

export const assignVisitSchema = z.object({
  personId: z.uuid(),
  elevatorId: z.uuid(),
  day: z.iso.date(),
  note,
});

export const assignCrewSchema = z
  .object({
    projectId: z.uuid(),
    personIds: z.array(z.uuid()).min(1).max(20),
    startOn: z.iso.date(),
    endOn: z.iso.date(),
    note,
  })
  .refine((v) => v.endOn >= v.startOn, {
    path: ["endOn"],
    message: "end_before_start",
  });

/** The Assign Installers form: one row per installer, sent on as `personIds`. */
export const assignCrewFormSchema = z
  .object({
    projectId: z.uuid(),
    crew: z
      .array(z.object({ personId: z.uuid() }))
      .min(1)
      .max(20),
    startOn: z.iso.date(),
    endOn: z.iso.date(),
    note,
  })
  .refine((v) => v.endOn >= v.startOn, { path: ["endOn"], message: "end_before_start" });

export const cancelEntrySchema = z.object({
  id: z.uuid(),
  version: z.number().int().min(1),
  reason: z.string().trim().min(3).max(500),
});

export const visitRecordedSchema = z.object({
  entryId: z.uuid(),
  elevatorId: z.uuid(),
  authorId: z.uuid(),
  occurredAt: z.iso.datetime({ offset: true }),
});
