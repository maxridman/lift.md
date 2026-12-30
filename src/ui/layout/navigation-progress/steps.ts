import { locales } from "@/i18n/routing";

/** What a person sees while a page loads, in order (ADR-121; times chosen with Max 2026-12-30). */
export type LoadingStep = "none" | "bar" | "window" | "longer" | "late";

const ORDER: readonly LoadingStep[] = ["none", "bar", "window", "longer", "late"];

export const LOADING_STEPS: readonly { step: LoadingStep; afterMs: number }[] = [
  { step: "bar", afterMs: 300 },
  { step: "window", afterMs: 2_000 },
  { step: "longer", afterMs: 5_000 },
  { step: "late", afterMs: 10_000 },
];

export function reached(step: LoadingStep, at: LoadingStep): boolean {
  return ORDER.indexOf(step) >= ORDER.indexOf(at);
}

/**
 * Whether the window covers the page. A search, filter or sort on the same page
 * keeps only the bar, so nothing hides the field someone is typing in; the
 * window comes when it is clearly late.
 */
export function showsWindow(step: LoadingStep, samePage: boolean): boolean {
  return reached(step, samePage ? "late" : "window");
}

/**
 * The path of a router href without its language, query and hash: "/ru/tasks?x=1"
 * is "/tasks". `base` is the current address, because "?x=1" alone is allowed.
 */
export function pagePath(href: string, base: string): string {
  const { pathname } = new URL(href, base);
  const [, first = "", ...rest] = pathname.split("/");
  const path = (locales as readonly string[]).includes(first) ? `/${rest.join("/")}` : pathname;
  return path.length > 1 ? path.replace(/\/$/, "") : path;
}
