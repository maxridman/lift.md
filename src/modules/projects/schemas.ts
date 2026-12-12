import { z } from "zod";

import { PROJECT_STATUSES, STAGES } from "./engine/stages";

/** Zod schemas for the projects module's inputs (docs/API.md, ADR-058). */

const isoDate = z.iso.date();
/** Optional text: empty means none. */
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));
const reason = z.string().trim().min(3).max(500);

export const stageSchema = z.enum(STAGES);
export const projectStatusSchema = z.enum(PROJECT_STATUSES);

const datesOrdered = (v: { plannedStart?: string | null; plannedEnd?: string | null }) =>
  !v.plannedStart || !v.plannedEnd || v.plannedStart <= v.plannedEnd;

export const createProjectSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    clientId: z.uuid(),
    buildingId: z.uuid(),
    managerId: z.uuid().nullish(),
    plannedStart: isoDate.nullish(),
    plannedEnd: isoDate.nullish(),
    description: optText(5000),
  })
  .refine(datesOrdered, { path: ["plannedEnd"], message: "errors.dateOrder" });

export const updateProjectSchema = z
  .object({
    id: z.uuid(),
    version: z.number().int().min(1),
    title: z.string().trim().min(1).max(200),
    managerId: z.uuid().nullish(),
    plannedStart: isoDate.nullish(),
    plannedEnd: isoDate.nullish(),
    description: optText(5000),
  })
  .refine(datesOrdered, { path: ["plannedEnd"], message: "errors.dateOrder" });

export const advanceStageSchema = z.object({ id: z.uuid(), from: stageSchema });
export const stepBackStageSchema = z.object({ id: z.uuid(), from: stageSchema, reason });
export const setProjectStatusSchema = z
  .object({
    id: z.uuid(),
    status: z.enum(["active", "on_hold", "cancelled"]),
    reason: optText(500),
  })
  .refine((v) => v.status !== "cancelled" || (v.reason?.length ?? 0) >= 3, {
    path: ["reason"],
    message: "errors.required",
  });

export const listProjectsSchema = z.object({
  status: projectStatusSchema.optional(),
  stage: stageSchema.optional(),
  clientId: z.uuid().optional(),
  managerId: z.uuid().optional(),
  q: z.string().trim().max(100).optional(),
  open: z.boolean().optional(),
  limit: z.number().int().min(1).max(500).default(200),
});

export const projectIdSchema = z.object({ id: z.uuid() });
export const projectHistorySchema = z.object({
  id: z.uuid(),
  before: z.number().int().positive().optional(),
  limit: z.number().int().min(1).max(200).default(100),
});
