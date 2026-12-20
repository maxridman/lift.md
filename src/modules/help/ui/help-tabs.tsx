"use client";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Link, usePathname } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import { callAction, EmptyState, ErrorState, Skeleton, Tabs } from "@/ui";

import type { HelpArticleView } from "../engine/article";
import { HelpArticle } from "./help-article";

/** The URL parameter that keeps the Help tab open, so a help link can be shared. */
export const HELP_PARAM = "help";

type Loaded =
  { state: "error"; requestId: string } | { state: "ready"; article: HelpArticleView | null };

export type LoadHelp = (input: { path: string }) => Promise<ActionResult<HelpArticleView | null>>;

/**
 * Two tabs above every window (ADR-100, Max: a separate tab, not a side
 * panel): the window itself and Help. Help shows the window's article in
 * place of the window, which stays mounted underneath, so going back is
 * instant and keeps what was typed. The choice lives in `?help=1`, changed
 * with the History API, so the page is not loaded again.
 */
export function HelpTabs({
  windowLabel,
  load,
  children,
}: {
  windowLabel: string | undefined;
  load: LoadHelp;
  children: ReactNode;
}) {
  const t = useTranslations("help");
  const pathname = usePathname();
  const params = useSearchParams();
  const open = params.get(HELP_PARAM) === "1";
  const [loaded, setLoaded] = useState<Record<string, Loaded>>({});
  const current = loaded[pathname];

  // Paths being fetched now, so a re-render does not fetch twice.
  const inFlight = useRef(new Set<string>());

  useEffect(() => {
    if (!open || current || inFlight.current.has(pathname)) return;
    const path = pathname;
    inFlight.current.add(path);
    void callAction(() => load({ path })).then((result) => {
      inFlight.current.delete(path);
      setLoaded((m) => ({
        ...m,
        [path]: result.ok
          ? { state: "ready", article: result.data }
          : { state: "error", requestId: result.problem.requestId },
      }));
    });
  }, [open, current, pathname, load]);

  // Forgetting the failed result shows the skeleton and lets the effect fetch again.
  const retry = () =>
    setLoaded((m) => {
      const rest = { ...m };
      delete rest[pathname];
      return rest;
    });

  // The help centre is help itself.
  if (pathname === "/help" || pathname.startsWith("/help/")) return <>{children}</>;

  const choose = (value: "window" | "help") => {
    const url = new URL(window.location.href);
    if (value === "help") url.searchParams.set(HELP_PARAM, "1");
    else url.searchParams.delete(HELP_PARAM);
    window.history.pushState(null, "", url);
  };

  return (
    <>
      <Tabs
        className="-mt-2"
        panels={false}
        value={open ? "help" : "window"}
        onValueChange={choose}
        items={[
          { value: "window", label: windowLabel ?? t("tabWindow") },
          { value: "help", label: t("tabHelp") },
        ]}
      />
      <div className={open ? "hidden" : "contents"}>{children}</div>
      {open ? (
        <div data-testid="help-tab" className="flex flex-col gap-4">
          <HelpPanel loaded={current} retry={retry} />
          <Link href="/help" className="text-body text-primary underline-offset-2 hover:underline">
            {t("allArticles")}
          </Link>
        </div>
      ) : null}
    </>
  );
}

function HelpPanel({ loaded, retry }: { loaded: Loaded | undefined; retry: () => void }) {
  const t = useTranslations("help");
  if (!loaded) {
    return (
      <div aria-busy="true" aria-label={t("loading")} className="flex max-w-4xl flex-col gap-3">
        <Skeleton className="w-1/3" />
        <Skeleton rows={3} />
        <Skeleton shape="block" />
      </div>
    );
  }
  if (loaded.state === "error") {
    return <ErrorState title={t("error")} requestId={loaded.requestId} onRetry={retry} />;
  }
  if (!loaded.article) {
    return <EmptyState title={t("none")} description={t("noneHint")} />;
  }
  return <HelpArticle article={loaded.article} />;
}
