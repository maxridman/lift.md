"use client";

import dynamic from "next/dynamic";
import { useLocale } from "next-intl";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
} from "react";

import { z } from "zod";

import { usePathname } from "@/i18n/navigation";

import { GUIDE_TARGETS, type HelpGuideView, startIndex } from "../engine/guide";
import { closeHelpTab } from "./help-param";

/** The player and Driver.js load only when someone starts a guide. */
const GuidePlayer = dynamic(() => import("./guide-player").then((m) => m.GuidePlayer), {
  ssr: false,
});

/** Kept for this tab, so a guide goes on after the page is loaded again. */
const STORAGE_KEY = "crm-guide";
/** A guide left longer than this is forgotten instead of resumed. */
const RESUME_MS = 30 * 60_000;

/** Checked when read back: a tab may hold a guide saved by an older version of the CRM. */
const runSchema = z.object({
  guide: z.object({
    id: z.string(),
    howTo: z.number(),
    title: z.string(),
    steps: z.array(
      z.object({
        text: z.string(),
        page: z.string().regex(/^\/(?!\/)/),
        target: z.string().optional(),
        kind: z.enum(["look", "open", "choose", "fill", "commit"]).optional(),
        optional: z.boolean().optional(),
      }),
    ),
  }),
  index: z.number().int().nonnegative(),
  locale: z.string(),
  at: z.number(),
});

interface GuideRun {
  guide: HelpGuideView;
  index: number;
  locale: string;
  at: number;
}

/** sessionStorage as an external store; the text is what React compares. */
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
function readText(): string | null {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}
function save(run: GuideRun | null): void {
  try {
    if (run) window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(run));
    else window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage switched off: no guide starts; the written steps are still there.
  }
  for (const listener of listeners) listener();
}

function parse(text: string | null, locale: string): GuideRun | null {
  if (!text) return null;
  try {
    const read = runSchema.safeParse(JSON.parse(text));
    if (!read.success) return null;
    // Only controls this version knows.
    if (read.data.guide.steps.some((s) => s.target && !(s.target in GUIDE_TARGETS))) return null;
    const run = read.data as GuideRun;
    // The steps are in the language the guide was started in.
    const fresh = run.locale === locale && Date.now() - run.at < RESUME_MS;
    return fresh && run.guide.steps[run.index] ? run : null;
  } catch {
    return null;
  }
}

/** Drops the guide being played, on sign-out. */
export function forgetGuide(): void {
  save(null);
}

interface GuideApi {
  start: (guide: HelpGuideView) => void;
}

const GuideContext = createContext<GuideApi | null>(null);

/** Null outside the office shell (the technician's phone pages): no "Show me" there. */
export function useGuides(): GuideApi | null {
  return useContext(GuideContext);
}

/**
 * Runs one on-screen guide at a time over the whole office shell (ADR-105
 * step 1). It lives above the pages, so a guide goes on from page to page.
 */
export function GuideProvider({ children }: { children: ReactNode }) {
  const locale = useLocale();
  const pathname = usePathname();
  const text = useSyncExternalStore(subscribe, readText, () => null);
  const run = useMemo(() => parse(text, locale), [text, locale]);

  const start = useCallback(
    (guide: HelpGuideView) => {
      closeHelpTab();
      save({ guide, index: startIndex(guide.steps, pathname), locale, at: Date.now() });
    },
    [locale, pathname],
  );
  const api = useMemo(() => ({ start }), [start]);
  const go = useCallback((index: number) => run && save({ ...run, index, at: Date.now() }), [run]);
  const stop = useCallback(() => save(null), []);

  return (
    <GuideContext value={api}>
      {children}
      {run ? <GuidePlayer guide={run.guide} index={run.index} onGo={go} onStop={stop} /> : null}
    </GuideContext>
  );
}
