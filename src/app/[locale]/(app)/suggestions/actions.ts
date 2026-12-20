"use server";

import { runAction } from "@/modules/identity";
import {
  commentSuggestion,
  commentSuggestionSchema,
  setSuggestionStatus,
  setSuggestionStatusSchema,
  submitSuggestion,
  submitSuggestionSchema,
  supportSuggestion,
  voteSuggestionSchema,
} from "@/modules/suggestions";
import { getDb } from "@/platform/db";

/* Server actions for improvement requests (ADR-100 part C); each service authorizes again. */

const PAGES = {
  revalidate: [
    "/[locale]/suggestions",
    "/[locale]/suggestions/[id]",
    "/[locale]/admin/suggestions",
  ],
} as const;

export async function submitSuggestionAction(raw: unknown) {
  return runAction(
    raw,
    submitSuggestionSchema,
    (ctx, i, tx) => submitSuggestion(tx ?? getDb(), ctx, i),
    {
      ...PAGES,
      name: "suggestions.submit",
      idempotency: { scope: "suggestions.submit" },
    },
  );
}

export async function supportSuggestionAction(raw: unknown) {
  return runAction(raw, voteSuggestionSchema, (ctx, i) => supportSuggestion(getDb(), ctx, i), {
    ...PAGES,
    name: "suggestions.support",
  });
}

export async function commentSuggestionAction(raw: unknown) {
  return runAction(raw, commentSuggestionSchema, (ctx, i) => commentSuggestion(getDb(), ctx, i), {
    ...PAGES,
    name: "suggestions.comment",
  });
}

export async function setSuggestionStatusAction(raw: unknown) {
  return runAction(
    raw,
    setSuggestionStatusSchema,
    (ctx, i) => setSuggestionStatus(getDb(), ctx, i),
    {
      ...PAGES,
      name: "suggestions.setStatus",
    },
  );
}
