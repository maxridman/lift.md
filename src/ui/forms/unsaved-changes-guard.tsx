"use client";
/*
 * Warns before leaving with unsaved changes: browser tab close/reload via
 * beforeunload, and in-app link clicks via a capture-phase click listener
 * (the App Router has no route-change blocking API).
 */
import { useTranslations } from "next-intl";
import { useEffect } from "react";

export function shouldInterceptClick(e: MouseEvent, origin: string): boolean {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
    return false;
  const anchor = (e.target as Element | null)?.closest?.("a[href]");
  if (!(anchor instanceof HTMLAnchorElement)) return false;
  if (anchor.target && anchor.target !== "_self") return false;
  if (anchor.hasAttribute("download")) return false;
  const url = new URL(anchor.href, origin);
  if (url.origin !== origin) return false;
  const here = new URL(window.location.href);
  return !(url.pathname === here.pathname && url.search === here.search);
}

export function UnsavedChangesGuard({ when, message }: { when: boolean; message?: string }) {
  const t = useTranslations("ui");
  const text = message ?? t("unsavedChanges");
  useEffect(() => {
    if (!when) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    const onClick = (e: MouseEvent) => {
      if (shouldInterceptClick(e, window.location.origin) && !window.confirm(text)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [when, text]);
  return null;
}
