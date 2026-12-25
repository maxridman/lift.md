import type { CheckedAnswer } from "../../src/modules/assistant";
import type { TestQuestion } from "./questions";

/** Pure scoring of the assistant's answer test; the limits are ROADMAP criterion 4 of ADR-105. */
export const COVERED_SHARE = 0.9;
export const UNCOVERED_MIN = 14;

export type Verdict =
  "right" | "wrong article" | "said it doesn't know" | "made something up" | "failed";

/** What one answer is worth; null stands for no usable answer. */
export function judge(q: TestQuestion, answer: CheckedAnswer | null): Verdict {
  if (!answer) return "failed";
  if (!q.articles && !q.guides) return answer.answered ? "made something up" : "right";
  if (!answer.answered) return "said it doesn't know";
  const guide = answer.guideId !== null && (q.guides ?? []).includes(answer.guideId);
  const article = answer.articleIds.some((id) => (q.articles ?? []).includes(id));
  return guide || article ? "right" : "wrong article";
}

export interface Scored {
  locale: string;
  covered: boolean;
  verdict: Verdict;
}

export interface Score {
  /** Right answers of the covered questions, per language. */
  covered: { locale: string; right: number; of: number }[];
  uncovered: { right: number; of: number };
  passed: boolean;
}

export function score(results: readonly Scored[]): Score {
  const right = (list: readonly Scored[]) => list.filter((r) => r.verdict === "right").length;
  const covered = [...new Set(results.map((r) => r.locale))].map((locale) => {
    const own = results.filter((r) => r.locale === locale && r.covered);
    return { locale, right: right(own), of: own.length };
  });
  const rest = results.filter((r) => !r.covered);
  const uncovered = { right: right(rest), of: rest.length };
  return {
    covered,
    uncovered,
    passed:
      covered.length > 0 &&
      covered.every((c) => c.of > 0 && c.right / c.of >= COVERED_SHARE) &&
      uncovered.right >= UNCOVERED_MIN,
  };
}

/** The value a share of the list stays within (0.5 is the median); 0 for an empty list. */
export function percentile(values: readonly number[], share: number): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)] ?? 0;
}
