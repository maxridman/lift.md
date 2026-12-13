"use client";

import { useEffect, useState } from "react";

import { useRouter } from "@/i18n/navigation";

const BUDGET_MS = 5 * 60_000;

/**
 * While a background job moves a record on (an import being parsed or
 * committed), refreshes the server page, slowing from 2 s to `maxDelayMs`
 * (10 s) and stopping after `budgetMs` (about five minutes). Returns true
 * once it gave up.
 */
export function useRefreshWhile(
  working: boolean,
  options: { budgetMs?: number; maxDelayMs?: number } = {},
): boolean {
  const budget = options.budgetMs ?? BUDGET_MS;
  const maxDelay = options.maxDelayMs ?? 10_000;
  const router = useRouter();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!working) return;
    let delay = 2_000;
    let waited = 0;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      if (waited >= budget) {
        setSlow(true);
        return;
      }
      timer = setTimeout(() => {
        waited += delay;
        delay = Math.min(delay * 1.5, maxDelay);
        router.refresh();
        tick();
      }, delay);
    };
    tick();
    return () => clearTimeout(timer);
  }, [working, router, budget, maxDelay]);
  // A "slow" notice left from an earlier wait never shows once it ended.
  return slow && working;
}
