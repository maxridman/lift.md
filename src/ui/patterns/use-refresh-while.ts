"use client";

import { useEffect, useState } from "react";

import { useRouter } from "@/i18n/navigation";

const BUDGET_MS = 5 * 60_000;

/**
 * While a background job moves a record on (an import being parsed or
 * committed), refreshes the server page, slowing from 2 s to 10 s and
 * stopping after about five minutes. Returns true once it gave up.
 */
export function useRefreshWhile(working: boolean): boolean {
  const router = useRouter();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!working) return;
    let delay = 2_000;
    let waited = 0;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      if (waited >= BUDGET_MS) {
        setSlow(true);
        return;
      }
      timer = setTimeout(() => {
        waited += delay;
        delay = Math.min(delay * 1.5, 10_000);
        router.refresh();
        tick();
      }, delay);
    };
    tick();
    return () => clearTimeout(timer);
  }, [working, router]);
  // A "slow" notice left from an earlier wait never shows once it ended.
  return slow && working;
}
