import type { HelpArticleText } from "./article";

/**
 * Help search (ADR-100): every word of the query must appear in the article,
 * case and diacritics ignored (ș = s, ă = a, ё = е). Pure.
 */
export function foldText(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").replace(/ё/g, "е").toLowerCase();
}

export function articleWords(text: HelpArticleText): string {
  const parts = [
    text.title,
    text.purpose,
    ...text.access,
    ...text.screen.flatMap((p) => [p.label, p.text]),
    ...text.howTo.flatMap((h) => [h.title, ...h.steps, h.note ?? ""]),
    ...(text.statuses ?? []).flatMap((s) => [s.label, s.text]),
    ...(text.mistakes ?? []).flatMap((m) => [m.problem, m.fix]),
  ];
  return foldText(parts.join(" \n "));
}

export function queryTerms(query: string): string[] {
  return foldText(query)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 0);
}

/** Rank: 0 = no match; title hits count more than body hits. */
export function scoreArticle(text: HelpArticleText, terms: readonly string[]): number {
  if (terms.length === 0) return 0;
  const body = articleWords(text);
  const title = foldText(text.title);
  let score = 0;
  for (const term of terms) {
    if (!body.includes(term)) return 0;
    score += title.includes(term) ? 3 : 1;
  }
  return score;
}
