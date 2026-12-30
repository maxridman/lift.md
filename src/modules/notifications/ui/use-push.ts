"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useState, useSyncExternalStore } from "react";

import { useProblem, useToast } from "@/ui";

import { pushState, type PushState, turnOnPush } from "./push-browser";

const CHANGED = "lift:push";
/** Tells every card on the page that this browser's pushes went on or off. */
export const pushChanged = () => window.dispatchEvent(new Event(CHANGED));

export function subscribePush(onChange: () => void): () => void {
  // Permission can change in the browser's own settings while the tab is hidden.
  window.addEventListener(CHANGED, onChange);
  document.addEventListener("visibilitychange", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    document.removeEventListener("visibilitychange", onChange);
  };
}

/** This browser's push state (null while the server renders) and Turn On. */
export function usePush(publicKey: string): {
  state: PushState | null;
  busy: boolean;
  turnOn: () => Promise<void>;
} {
  const t = useTranslations("push");
  const locale = useLocale();
  const toast = useToast();
  const report = useProblem();
  const state = useSyncExternalStore<PushState | null>(subscribePush, pushState, () => null);
  const [busy, setBusy] = useState(false);
  const turnOn = useCallback(async () => {
    setBusy(true);
    try {
      const result = await turnOnPush(publicKey, locale);
      if (result.state === "on") toast.add({ tone: "success", title: t("turnedOn") });
      else if (result.saved && !result.saved.ok) report(result.saved.problem);
    } catch {
      // The browser could not reach its push service (offline, a company network, Brave's default).
      toast.add({ tone: "danger", title: t("failed"), description: t("failedHint") });
    } finally {
      setBusy(false);
      pushChanged();
    }
  }, [publicKey, locale, toast, t, report]);
  return { state, busy, turnOn };
}
