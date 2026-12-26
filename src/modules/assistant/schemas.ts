import { z } from "zod";

import { LINES, MAX_BUDGET_CENTS, MAX_QUESTION } from "./engine/limits";

/** Zod schemas for the assistant module's inputs (docs/API.md, ADR-105). */
const placeSchema = z.object({
  conversationId: z.uuid(),
  /** The window it is asked from, without the locale and the search text. */
  path: z
    .string()
    .max(500)
    .regex(/^\/(?!\/)[^?#]*$/),
  /** Read the answer aloud. */
  speak: z.boolean().default(false),
});
export const askQuestionSchema = placeSchema.extend({
  text: z.string().trim().min(1).max(MAX_QUESTION),
});
/** A recorded question; the bytes are checked by the service. */
export const askByVoiceSchema = placeSchema;

export const questionIdSchema = z.object({ id: z.uuid() });
export const guideIdSchema = z.object({ guideId: z.string().regex(/^[a-z][a-z0-9-]{1,59}$/) });

export const saveBudgetSchema = z.object({
  /** Which budget: the assistant's, or the parts search's (ADR-108). */
  line: z.enum(LINES).default("assistant"),
  /** Whole US dollars. */
  monthlyBudgetUsd: z.coerce
    .number()
    .int()
    .min(0)
    .max(MAX_BUDGET_CENTS / 100),
  version: z.coerce.number().int().min(1),
});
