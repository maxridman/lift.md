/** Open items the overview lists, most urgent first (ADR-060). */
export const PROBLEM_KEYS = [
  "efacturaFailed",
  "stopsLong",
  "actEditsReturned",
  "statementsStale",
  "milestonesDue",
  "bankToReview",
  "idleToConfirm",
  "partsToApprove",
  "actEditsWaiting",
  "ordersLate",
  "tasksOverdue",
  "offersAwaitingApproval",
] as const;
export type ProblemKey = (typeof PROBLEM_KEYS)[number];

export interface Problem {
  key: ProblemKey;
  n: number;
}

/** Counts by key as a list. */
export function problemsOf(counts: Partial<Record<ProblemKey, number>>): Problem[] {
  return PROBLEM_KEYS.flatMap((key) => {
    const n = counts[key];
    return n === undefined ? [] : [{ key, n }];
  });
}

/** Drops empty items and orders the rest by urgency. */
export function rankProblems(items: readonly Problem[]): Problem[] {
  return items
    .filter((p) => p.n > 0)
    .sort((a, b) => PROBLEM_KEYS.indexOf(a.key) - PROBLEM_KEYS.indexOf(b.key));
}
