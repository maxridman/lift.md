"use client";

import { useEffect } from "react";

import { useRouter } from "@/i18n/navigation";

/** The default pace: a page that is open and visible re-reads every 15 seconds. */
export const LIVE_REFRESH_MS = 15_000;

/**
 * Re-reads the server page while it is open and visible, and once more when
 * it becomes visible again, so what colleagues add shows on its own. A hidden
 * tab costs nothing. `router.refresh()` keeps client state (open dialogs,
 * uploads in progress, scroll).
 */
export function useLiveRefresh(ms = LIVE_REFRESH_MS): void {
  const router = useRouter();
  useEffect(() => {
    const visible = () => document.visibilityState === "visible";
    const id = window.setInterval(() => {
      if (visible()) router.refresh();
    }, ms);
    const onVisible = () => {
      if (visible()) router.refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router, ms]);
}
