import { z } from "zod";

import {
  LENGTHS,
  LOCALES,
  MAX_ADDRESS,
  MAX_INSTRUCTIONS,
  MAX_NAME,
  MODELS,
  SPEED,
  STABILITY,
  TONES,
  VOICE_MODELS,
} from "./engine/limits";

const version = z.coerce.number().int().min(0);
/** One line of plain text: a line break in a name would start a new rule in the prompt. */
const line = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(/^[^\p{Cc}]*$/u, { error: "errors.plainText" });
const orNull = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === "" || v === undefined ? null : v), schema.nullable());
/** Several lines of plain text. */
const instructions = z
  .string()
  .trim()
  .max(MAX_INSTRUCTIONS)
  .regex(/^(?:[^\p{Cc}]|[\n\r\t])*$/u, { error: "errors.plainText" });
const voiceId = orNull(
  z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{8,64}$/, { error: "errors.voiceId" }),
);

export const requestCallSchema = z.object({});
export const callIdSchema = z.object({ callId: z.uuid() });
/** `problem`: why the browser lost the line, in the provider's words; only logged. */
export const hangUpSchema = callIdSchema.extend({ problem: line(300).optional().catch(undefined) });

export const saveSettingsSchema = z.object({
  nameRo: line(MAX_NAME).min(1),
  nameRu: line(MAX_NAME).min(1),
  nameEn: line(MAX_NAME).min(1),
  tone: z.enum(TONES),
  answerLength: z.enum(LENGTHS),
  jokes: z.boolean(),
  instructions,
  voiceModel: z.enum(VOICE_MODELS),
  voiceIdRo: voiceId,
  voiceIdRu: voiceId,
  voiceIdEn: voiceId,
  speed: z.coerce.number().int().min(SPEED.min).max(SPEED.max),
  stability: z.coerce.number().int().min(STABILITY.min).max(STABILITY.max),
  model: z.enum(MODELS),
  version,
});

/** "" from a form means "as for everyone". */
export const savePersonSchema = z.object({
  userId: z.uuid(),
  language: orNull(z.enum(LOCALES)),
  addressRo: orNull(line(MAX_ADDRESS)),
  addressRu: orNull(line(MAX_ADDRESS)),
  addressEn: orNull(line(MAX_ADDRESS)),
  tone: orNull(z.enum(TONES)),
  answerLength: orNull(z.enum(LENGTHS)),
  jokes: z.preprocess(
    (v) => (v === "yes" ? true : v === "no" ? false : v === "" || v === undefined ? null : v),
    z.boolean().nullable(),
  ),
  instructions: instructions.nullish().transform((v) => v || null),
  /** 0 for a person without a format yet. */
  version,
});
/** A person's own format: whose it is comes from the session. */
export const saveMyFormatSchema = savePersonSchema.omit({ userId: true });
