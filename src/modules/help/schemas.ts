import { z } from "zod";

import { MAX_NOTE } from "./engine/notes";

/** Zod schemas for company notes on help articles (ADR-100 step 6). */

const optText = z
  .string()
  .trim()
  .max(MAX_NOTE)
  .nullish()
  .transform((v) => v || undefined);

const articleId = z
  .string()
  .regex(/^[a-z][a-z0-9-]{1,59}$/)
  .max(60);

export const listNotesSchema = z.object({ articleId, locale: z.string().max(10) });

/**
 * A company note from the form: text in at least one language (the others
 * optional) and an optional picture. `id` and `version` edit an existing note.
 */
export const saveNoteSchema = z
  .object({
    id: z.uuid().nullish(),
    version: z.number().int().min(1).nullish(),
    articleId,
    bodyRo: optText,
    bodyRu: optText,
    bodyEn: optText,
    imageFileIds: z.array(z.uuid()).max(1).default([]),
  })
  .superRefine((v, ctx) => {
    if (!v.bodyRo && !v.bodyRu && !v.bodyEn) {
      ctx.addIssue({ code: "custom", path: ["bodyRo"], message: "errors.helpNoteRequired" });
    }
    if (v.id && !v.version)
      ctx.addIssue({ code: "custom", path: ["version"], message: "errors.required" });
  });

export const archiveNoteSchema = z.object({
  id: z.uuid(),
  version: z.number().int().min(1),
});
