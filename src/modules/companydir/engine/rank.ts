/**
 * Ranking of company-name search candidates (ADR-062, plan step 5). Pure:
 * the database returns a bounded set of candidates (prefix hits and the
 * nearest names by word similarity) and this orders them:
 * 1. how the name matches: the same name, then a name that starts with the
 *    query, then one with a word that starts with it, then similar names;
 * 2. status: active, then in liquidation or insolvent, then liquidated, then
 *    removed from the register;
 * 3. closer names first (higher word similarity, then shorter);
 * 4. name and id, so equal candidates keep a stable order.
 */
export interface RankCandidate {
  id: string;
  name: string;
  nameNorm: string;
  status: string;
  /** word_similarity(query, name_norm), 0 to 1. */
  similarity: number;
}

/** Similar names below this word similarity are left out. */
export const MIN_WORD_SIMILARITY = 0.4;

const STATUS_RANK: Readonly<Record<string, number>> = {
  active: 0,
  in_liquidation: 1,
  insolvent: 1,
  liquidated: 2,
};

export function statusRank(status: string): number {
  return STATUS_RANK[status] ?? 3;
}

/** 0 same name, 1 starts with the query, 2 a word starts with it, 3 similar, null no match. */
export function matchTier(norm: string, candidate: RankCandidate): 0 | 1 | 2 | 3 | null {
  if (candidate.nameNorm === norm) return 0;
  if (candidate.nameNorm.startsWith(norm)) return 1;
  if (candidate.nameNorm.includes(` ${norm}`)) return 2;
  return candidate.similarity >= MIN_WORD_SIMILARITY ? 3 : null;
}

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The best `limit` candidates for the folded query `norm`, each company once. */
export function rankNameCandidates<T extends RankCandidate>(
  norm: string,
  candidates: readonly T[],
  limit: number,
): T[] {
  const seen = new Set<string>();
  const ranked: { candidate: T; tier: number; status: number }[] = [];
  for (const candidate of candidates) {
    if (seen.has(candidate.id)) continue;
    seen.add(candidate.id);
    const tier = matchTier(norm, candidate);
    if (tier === null) continue;
    ranked.push({ candidate, tier, status: statusRank(candidate.status) });
  }
  ranked.sort(
    (a, b) =>
      a.tier - b.tier ||
      a.status - b.status ||
      b.candidate.similarity - a.candidate.similarity ||
      a.candidate.nameNorm.length - b.candidate.nameNorm.length ||
      compareText(a.candidate.name, b.candidate.name) ||
      compareText(a.candidate.id, b.candidate.id),
  );
  return ranked.slice(0, limit).map((r) => r.candidate);
}

/**
 * The longest distinct words of a folded query, from 3 characters, longest
 * first (the first of equals): the filters of the KNN scans.
 */
export function longestWords(norm: string, count: number): string[] {
  const words = [...new Set(norm.split(" ").filter((w) => w.length >= 3))];
  return words
    .map((w, i) => ({ w, i }))
    .sort((a, b) => b.w.length - a.w.length || a.i - b.i)
    .slice(0, count)
    .map(({ w }) => w);
}
