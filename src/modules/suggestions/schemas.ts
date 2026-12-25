import { z } from "zod";

import {
  BUG_KIND,
  MAX_BENEFIT,
  MAX_COMMENT,
  MAX_FILES,
  MAX_PAGE,
  MAX_REASON,
  MAX_TEXT,
  MAX_TITLE,
  MAX_VERSION,
  SUGGESTION_KINDS,
  SUGGESTION_STATUSES,
  SUGGESTION_URGENCIES,
} from "./engine/suggestions";

/** Zod schemas for the suggestions module's inputs (docs/API.md, ADR-100). */

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const suggestionIdSchema = z.object({ id: z.uuid() });

export const submitSuggestionSchema = z
  .object({
    kind: z.enum(SUGGESTION_KINDS),
    title: z.string().trim().min(3).max(MAX_TITLE),
    /** The window it is about: its path without the locale, from the Help tab. */
    pagePath: z
      .string()
      .trim()
      .max(MAX_PAGE)
      .regex(/^\/(?!\/)[A-Za-z0-9/_\-[\]]*$/)
      .nullish()
      .transform((v) => v || null),
    pageLabel: optText(120),
    currentText: optText(MAX_TEXT),
    proposalText: z.string().trim().min(1).max(MAX_TEXT),
    benefitText: optText(MAX_BENEFIT),
    urgency: z.enum(SUGGESTION_URGENCIES).default("normal"),
    fileIds: z.array(z.uuid()).max(MAX_FILES).default([]),
  })
  // An error report must say what happened (currentText, textKeys).
  .superRefine((v, issue) => {
    if (v.kind === BUG_KIND && !v.currentText) {
      issue.addIssue({ code: "custom", path: ["currentText"], message: "errors.required" });
    }
  });

export const listSuggestionsSchema = z.object({
  /** all: every request; mine: the reader's own. */
  side: z.enum(["all", "mine"]).default("all"),
  status: z.enum([...SUGGESTION_STATUSES, "open", "any"]).default("any"),
  kind: z.enum(SUGGESTION_KINDS).optional(),
  q: z.string().trim().max(200).optional(),
  limit: z.number().int().min(1).max(500).default(200),
});

export const setSuggestionStatusSchema = z.object({
  id: z.uuid(),
  /** The request's version the manager saw: a stale form is refused. */
  version: z.number().int().min(1),
  status: z.enum(SUGGESTION_STATUSES),
  plannedVersion: optText(MAX_VERSION),
  declineReason: optText(MAX_REASON),
  duplicateOfNumber: z.number().int().min(1).nullish(),
});

export const commentSuggestionSchema = z.object({
  id: z.uuid(),
  body: z.string().trim().min(1).max(MAX_COMMENT),
});

export const voteSuggestionSchema = z.object({ id: z.uuid(), support: z.boolean() });
